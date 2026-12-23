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
import type { UnitState } from "../../types";
import { shortWay } from "./Courses";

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
/** Tiles from the middle of the engine to that of the first car, then from
 *  car to car. */
const ENGINE = 2.75;
const CAR = 2.45;
/** From the middle of a vehicle to its bogies. */
const BOGIE = 0.85;
/** It comes out of a station, and goes into one, over this many tiles. */
const DOOR = 2.2;
/** Where it turns round in a station: none of it is seen so near to there. */
const INSIDE = 1.2;
/** Share of a tick over which its speed is measured. */
const NOW = 0.25;
/** Ticks at once, at the most: a game that is hurried on. */
const MOST = 20;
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

/** Where a vehicle stands on its two bogies: its middle at `s`, on the same
 *  side as `on` of the stations it comes out of the way it came. */
function standAt(way: TrainWay, s: number, on = s) {
  let from = 0;
  let to = way.at.length - 1;
  for (const door of way.doors) {
    if (way.at[door] <= on) from = door;
    else to = Math.min(to, door - 1);
  }
  const [ax, ay] = placeAlong(way, s + BOGIE, from, to);
  const [bx, by] = placeAlong(way, s - BOGIE, from, to);
  return {
    x: (ax + bx) / 2,
    y: (ay + by) / 2,
    heading: Math.atan2(ay - by, ax - bx),
  };
}

/** How much of it is outside: not in its first or last station, nor in one
 *  it comes out of the way it came. `v`: tiles a tick, it goes in and out
 *  between two ticks. */
function thereAt(way: TrainWay, s: number, v: number): number {
  const inside = Math.max(INSIDE, 1.1 * v);
  const long = way.at[way.at.length - 1];
  let there = Math.min(1, (s + DOOR / 4) / DOOR, (long + DOOR / 2 - s) / DOOR);
  for (const door of way.doors) {
    there = Math.min(there, (Math.abs(s - way.at[door]) - inside) / DOOR);
  }
  return Math.max(0, there);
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
  /** Tiles and radians a tick. */
  vx: number;
  vy: number;
  turn: number;
  /** It has just turned round inside a station, unseen. */
  jumps: boolean;
  /** How much of it there is at the end of the tick, 0..1. */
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
    if (t >= this.arrives) {
      const v = this.legs[this.legs.length - 1]?.v1 ?? ENDS;
      return this.long + (t - this.arrives) * v;
    }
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

  private tick = -1;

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
    const since = tick - this.tick;
    const ticks = since < 1 || since > MOST ? 1 : since;
    this.tick = tick;
    for (const [engine, train] of this.trains) {
      this.look(engine, train, units, tick);
      if (!this.place(engine, train, tick, ticks, out)) {
        this.forget(engine, train);
      }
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
    ticks: number,
    out: Vehicle[],
  ): boolean {
    const { run, ids, lost, long, owner, calledOff } = train;
    // How far it is and how fast it goes; the same a tick ago.
    const speed = (t: number) =>
      (train.at(t + NOW) - train.at(t - NOW)) / (2 * NOW);
    const head = train.at(tick);
    const v = speed(tick);
    const before = train.at(tick - ticks);
    const vBefore = speed(tick - ticks);
    const fades = calledOff === null ? 1 : 1 - (tick - calledOff.tick) / FADES;
    if (fades <= 0) return false;
    let left = false;
    for (let rank = 0; rank < ids.length; rank++) {
      const id = ids[rank];
      if (lost.has(id)) continue;
      const behind = rank === 0 ? 0 : ENGINE + (rank - 1) * CAR;
      const s = head - behind;
      const there = thereAt(run.line, s, v);
      const wasThere = thereAt(run.line, before - behind, vBefore);
      // All of it in the last station.
      if (s > long && Math.max(there, wasThere) <= 0) continue;
      left = true;
      const { x, y, heading } = standAt(run.line, s);
      const goes = v * ticks;
      const p = standAt(run.line, s + goes * NOW, s);
      const q = standAt(run.line, s - goes * NOW, s);
      out.push({
        ...{ id, owner, rank, of: ids.length, train: engine },
        ...{ x, y, heading },
        vx: (p.x - q.x) / (2 * NOW),
        vy: (p.y - q.y) / (2 * NOW),
        turn: shortWay(p.heading - q.heading) / (2 * NOW),
        jumps: run.line.doors.some(
          (d) => run.line.at[d] <= s && run.line.at[d] > before - behind,
        ),
        there: there * fades,
      });
    }
    return left;
  }
}
