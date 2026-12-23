/**
 * Crossings — the level crossings: where a road of Roads.ts goes over tracks.
 *
 * What happens there is what the trains do. When each of them comes by is
 * known as it leaves (units/Timetable.ts), so the crossing shuts in time and
 * opens as soon as the last car is past. Those on the road wait for it
 * (Drivers.ts). The game itself knows nothing of any of this.
 */

import type { KnownWays, TrainRun } from "../../../view/MotionPlanResolver";
import type { UnitState } from "../../types";
import { Timetable } from "../units/Timetable";
import { RIBBON_FLOATS } from "../utils/RailRibbon";
import { Drivers, type Stop } from "./Drivers";
import { PX } from "./PlaceAtlas";
import { type Road, type Span, SpanKind } from "./Plan";

/** A road that comes nearer to the way of the tracks than this only runs
 *  along them: the sine of it. */
const LEAST = Math.sin((34 * Math.PI) / 180);
/** From the middle of the tracks to the arm, pixels, when the road goes
 *  straight over: their bed is a tile wide on either side. */
const CLEAR = 9.5;
/** Pixels before the arm that the first one stops, at the white line. */
export const STANDS = 2.5;
/** Tracks no farther apart than this along the road are one crossing. */
const TOGETHER = 46;
/** The same tracks twice, where two railroads share them. */
const SAME = 3;
/** Ticks before the train is there that it shuts, and tiles past its last car
 *  that it opens. */
const LEAD = 32;
const PAST = 0.8;
/** It stays shut for a train that comes so many ticks after the last one. */
const SOON = 25;
/** Seconds its lights blink before the arms go down; how long they take. */
const WARNS = 0.6;
const LOWERS = 1.2;
const RAISES = 0.9;
/** A train whose length isn't known: none of it is in view yet, tiles. */
const TAIL = 18;
/** Ticks in which a train is gone that is called off (Rails.ts). */
const FADES = 9;
/** Trains looked at for a crossing in a tick, at the most. */
const LOOKS = 60;
/** Roads whose cars can wait at once (road.vert.glsl). */
export const QUEUES = 63;

/** Laid tracks (RailroadPass): straight pieces (utils/RailRibbon.ts) and the
 *  box around them, tiles. */
export interface Tracks {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
  readonly pieces: Float32Array;
}

/** One pair of tracks that a road goes over. Pixels. */
export interface Over {
  x: number;
  y: number;
  /** Which way the tracks go there. */
  ox: number;
  oy: number;
  /** How far along the road; the piece of it. */
  at: number;
  span: Span;
}

/** One side of a crossing: where the arm is. */
export interface Gate {
  /** The middle of the road there, pixels. */
  x: number;
  y: number;
  /** Which way they drive there: towards the tracks. */
  ux: number;
  uy: number;
  span: Span;
}

/** Where the sign with the lights stands, beside the arm: crossing.frag.glsl's,
 *  pixels. */
export function signOf({ x, y, ux, uy, span }: Gate): [number, number] {
  const side = span.left ? -1 : 1;
  const [rx, ry] = [-uy * side, ux * side];
  const out = span.wide / 2 + 1.2 + 2.5;
  return [x + rx * out - ux, y + ry * out - uy];
}

/** When a train comes by. */
interface Passage {
  engine: number;
  times: Timetable;
  /** Tiles of its way at which it is on the crossing, first and last. */
  s0: number;
  s1: number;
  /** The tick from which nobody goes over any more. */
  from: number;
  /** Called off: when it is gone. */
  until: number;
}

export interface Crossing {
  readonly over: readonly Over[];
  readonly gates: readonly Gate[];
  /** Where the arm is of those who drive along the road, and of those who come
   *  the other way: how far along it, NaN where the road is too short. */
  readonly before: number;
  readonly after: number;
  shut: boolean;
  /** 0 the arms are up, 1 down. */
  low: number;
  /** Seconds it has been shut. */
  since: number;
  readonly passages: Passage[];
  /** The trains that were looked at. */
  readonly told: WeakSet<TrainRun>;
}

/** Where `at` pixels along a road are, on which piece, and which way it goes
 *  there; null beyond its ends. */
function placeOn(road: Road, at: number): Gate | null {
  for (const span of road.spans) {
    const { ax, ay, bx, by, along } = span;
    const long = Math.hypot(bx - ax, by - ay);
    if (at < along || at > along + long || long < 0.01) continue;
    const ux = (bx - ax) / long;
    const uy = (by - ay) / long;
    const t = at - along;
    return { x: ax + ux * t, y: ay + uy * t, ux, uy, span };
  }
  return null;
}

/** All that a road goes over, from its first end on. */
function oversOf(road: Road, rails: readonly Tracks[]): Over[] {
  const out: Over[] = [];
  for (const span of road.spans) {
    if (span.kind !== SpanKind.Road) continue;
    // Tiles, as the tracks are: a whole number is the middle of one.
    const ax = span.ax / PX - 0.5;
    const ay = span.ay / PX - 0.5;
    const dx = span.bx / PX - 0.5 - ax;
    const dy = span.by / PX - 0.5 - ay;
    const long = Math.hypot(dx, dy);
    if (long < 1e-3) continue;
    const [x0, x1] = [Math.min(ax, ax + dx), Math.max(ax, ax + dx)];
    const [y0, y1] = [Math.min(ay, ay + dy), Math.max(ay, ay + dy)];
    for (const r of rails) {
      if (r.minX > x1 || r.maxX < x0 || r.minY > y1 || r.maxY < y0) continue;
      const p = r.pieces;
      for (let i = 0; i < p.length; i += RIBBON_FLOATS) {
        const px = p[i] - ax;
        const py = p[i + 1] - ay;
        const ex = p[i + 2] - p[i];
        const ey = p[i + 3] - p[i + 1];
        const cross = dx * ey - dy * ex;
        const rail = Math.hypot(ex, ey);
        if (Math.abs(cross) < LEAST * long * rail) continue;
        // How far along the road's piece, and along the rail's.
        const t = (px * ey - py * ex) / cross;
        const u = (px * dy - py * dx) / cross;
        if (t < 0 || t > 1 || u < 0 || u > 1) continue;
        out.push({
          x: span.ax + (span.bx - span.ax) * t,
          y: span.ay + (span.by - span.ay) * t,
          ox: ex / rail,
          oy: ey / rail,
          at: span.along + long * PX * t,
          span,
        });
      }
    }
  }
  out.sort((a, b) => a.at - b.at);
  return out.filter((o, i) => i === 0 || o.at - out[i - 1].at > SAME);
}

/** How far from the middle of the tracks the arm is, along the road. */
function clearOf({ ox, oy, span }: Over): number {
  const long = Math.hypot(span.bx - span.ax, span.by - span.ay);
  const ux = (span.bx - span.ax) / long;
  const uy = (span.by - span.ay) / long;
  const across = Math.abs(ux * oy - uy * ox);
  const with_ = Math.abs(ux * ox + uy * oy);
  return (CLEAR + (span.wide / 2) * with_) / across;
}

/** The crossings of a road, in the order in which one comes to them. */
export function crossingsOf(road: Road, rails: readonly Tracks[]): Crossing[] {
  const groups: Over[][] = [];
  for (const over of oversOf(road, rails)) {
    const last = groups[groups.length - 1];
    if (last && over.at - last[last.length - 1].at < TOGETHER) last.push(over);
    else groups.push([over]);
  }
  return groups.map((over) => {
    const first = over[0];
    const final = over[over.length - 1];
    const before = first.at - clearOf(first);
    const after = final.at + clearOf(final);
    const here = placeOn(road, before);
    const there = placeOn(road, after);
    const gates: Gate[] = [];
    if (here !== null) gates.push(here);
    // Those on the other side come the other way.
    if (there !== null) gates.push({ ...there, ux: -there.ux, uy: -there.uy });
    return {
      over,
      gates,
      before: here === null ? NaN : before,
      after: there === null ? NaN : after,
      shut: false,
      low: 0,
      since: 0,
      passages: [],
      told: new WeakSet<TrainRun>(),
    };
  });
}

/** The box around a road, tiles, and the crossings that it has. */
interface Known {
  /** What tracks they were found on. */
  rails: number;
  crossings: Crossing[];
  drivers: Drivers | null;
}

interface Box {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

function boxOf({ spans }: Road): Box {
  const xs = spans.flatMap((s) => [s.ax, s.bx]);
  const ys = spans.flatMap((s) => [s.ay, s.by]);
  return {
    minX: Math.min(...xs) / PX - 1,
    minY: Math.min(...ys) / PX - 1,
    maxX: Math.max(...xs) / PX + 1,
    maxY: Math.max(...ys) / PX + 1,
  };
}

const meet = (a: Box, b: Box) =>
  a.minX <= b.maxX && a.maxX >= b.minX && a.minY <= b.maxY && a.maxY >= b.minY;

export class Crossings {
  private readonly roads = new Map<Road, Known>();
  private readonly boxes = new WeakMap<Road, Box>();
  private readonly times = new WeakMap<TrainRun, Timetable>();
  private readonly ways = new WeakMap<TrainRun, Box>();
  /** Seconds of the game it was last worked out for. */
  private now = -Infinity;
  /** Those of the roads in view, and those of them where cars wait. */
  all: readonly Crossing[] = [];
  queues: readonly { road: Road; drivers: Drivers }[] = [];
  /** Changes whenever these do. */
  version = 0;

  constructor(private readonly mapW: number) {}

  /** The roads in view from now on, and all the tracks there are. */
  look(spans: Iterable<Span>, tracks: ReadonlyMap<number, Tracks>): void {
    const seen = new Set<Road>();
    for (const { road, gone } of spans) {
      if (road !== undefined && gone === 0) seen.add(road);
    }
    let changed = false;
    for (const road of this.roads.keys()) {
      if (seen.has(road)) continue;
      changed ||= this.roads.get(road)!.crossings.length > 0;
      this.roads.delete(road);
    }
    for (const road of seen) {
      let box = this.boxes.get(road);
      if (box === undefined) this.boxes.set(road, (box = boxOf(road)));
      const near: Tracks[] = [];
      let rails = 0;
      for (const [id, t] of tracks) {
        if (!meet(box, t)) continue;
        near.push(t);
        rails = (rails * 31 + id * 8191 + t.pieces.length) | 0;
      }
      const known = this.roads.get(road);
      if (known?.rails === rails) continue;
      const crossings = near.length === 0 ? [] : crossingsOf(road, near);
      changed ||= crossings.length > 0 || (known?.crossings.length ?? 0) > 0;
      // What stands there already stays as it is.
      for (const c of crossings) {
        const was = known?.crossings.find((o) =>
          o.over.some((a) => c.over.some((b) => Math.abs(a.at - b.at) < SAME)),
        );
        if (was) Object.assign(c, { shut: was.shut, low: was.low });
        if (was) c.since = was.since;
      }
      const waits = crossings.some((c) => c.gates.length > 0);
      const drivers = waits ? (known?.drivers ?? new Drivers(road)) : null;
      this.roads.set(road, { rails, crossings, drivers });
    }
    if (!changed) return;
    this.version++;
    const known = [...this.roads];
    this.all = known.flatMap(([, { crossings }]) => crossings);
    this.queues = known
      .flatMap(([road, { drivers }]) =>
        drivers?.any ? [{ road, drivers }] : [],
      )
      .slice(0, QUEUES);
  }

  clear(): void {
    if (this.roads.size === 0) return;
    this.roads.clear();
    this.all = this.queues = [];
    this.version++;
  }

  /** Once a tick: which trains come by, and when. `tailOf`: how far behind an
   *  engine its train ends, as far as anyone knows. */
  tick(
    units: ReadonlyMap<number, UnitState>,
    { trains }: KnownWays,
    tick: number,
    tailOf: (engine: number) => number | undefined,
  ): void {
    this.tailOf = tailOf;
    let left = LOOKS;
    for (const c of this.all) {
      for (const [engine, run] of trains) {
        if (c.told.has(run)) continue;
        if (!meet(this.wayOf(run), around(c))) {
          c.told.add(run);
          continue;
        }
        if (left-- <= 0) break;
        c.told.add(run);
        // The same train, told that it has to wait on its way: it comes later.
        for (let i = c.passages.length - 1; i >= 0; i--) {
          if (c.passages[i].engine === engine) c.passages.splice(i, 1);
        }
        this.pass(c, engine, run);
      }
      for (const p of c.passages) {
        if (p.until < Infinity || tick >= p.times.arrives - 1) continue;
        if (!units.get(p.engine)?.isActive) p.until = tick + FADES;
      }
    }
  }
  private tailOf: (engine: number) => number | undefined = () => undefined;

  private wayOf(run: TrainRun): Box {
    const known = this.ways.get(run);
    if (known !== undefined) return known;
    const { path } = run;
    const box = { minX: 1e9, minY: 1e9, maxX: -1, maxY: -1 };
    for (let i = 0; i < path.length; i++) {
      const x = path[i] % this.mapW;
      const y = (path[i] - x) / this.mapW;
      if (x < box.minX) box.minX = x;
      if (x > box.maxX) box.maxX = x;
      if (y < box.minY) box.minY = y;
      if (y > box.maxY) box.maxY = y;
    }
    this.ways.set(run, box);
    return box;
  }

  /** Notes when a train is on a crossing, each time that it is. */
  private pass(c: Crossing, engine: number, run: TrainRun): void {
    const at = c.over.map(({ x, y }) => [x / PX - 0.5, y / PX - 0.5]);
    const near = (x: number, y: number, far: number) =>
      at.some(([ox, oy]) => Math.abs(ox - x) < far && Math.abs(oy - y) < far);
    const { path } = run;
    let comes = false;
    for (let i = 0; i < path.length && !comes; i++) {
      const x = path[i] % this.mapW;
      comes = near(x, (path[i] - x) / this.mapW, 3);
    }
    if (!comes) return;
    const { line } = run;
    let times = this.times.get(run);
    if (!times) this.times.set(run, (times = new Timetable(run)));
    let s0 = NaN;
    for (let i = 0; i < line.at.length; i++) {
      const here = near(line.xs[i], line.ys[i], 1);
      if (here && Number.isNaN(s0)) s0 = line.at[i];
      if (Number.isNaN(s0) || (here && i + 1 < line.at.length)) continue;
      const s1 = line.at[i];
      const from = times.when(s0) - LEAD;
      c.passages.push({ engine, times, s0, s1, from, until: Infinity });
      s0 = NaN;
    }
  }

  /** Whether some train is on it or about to be, `more` ticks later. */
  private expects(c: Crossing, t: number, more: number): boolean {
    for (let i = c.passages.length - 1; i >= 0; i--) {
      const p = c.passages[i];
      if (t + more < p.from) continue;
      const tail = this.tailOf(p.engine) ?? TAIL;
      if (t < p.until && p.times.at(t) - tail <= p.s1 + PAST) return true;
      c.passages.splice(i, 1);
    }
    return false;
  }

  /** As it all is at second `now` of the game. */
  step(now: number): void {
    const dt = now - this.now;
    this.now = now;
    // It is seen for the first time, or again: it is as it has long been.
    const long = dt < 0 || dt > 3;
    for (const c of this.all) {
      const shut = this.expects(c, now * 10, c.shut ? SOON : 0);
      if (shut !== c.shut) c.since = 0;
      else c.since += long ? 0 : dt;
      c.shut = shut;
      if (long) c.low = shut ? 1 : 0;
      else if (!shut) c.low = Math.max(0, c.low - dt / RAISES);
      else if (c.since > WARNS) c.low = Math.min(1, c.low + dt / LOWERS);
    }
    for (const { road, drivers } of this.queues) {
      const { crossings } = this.roads.get(road)!;
      const stops = (way: 1 | -1): Stop[] =>
        crossings.map((c) => ({
          at: (way > 0 ? c.before : -c.after) - STANDS,
          shut: c.shut,
        }));
      drivers.step(now, stops(1), stops(-1));
    }
  }
}

/** The tiles around a crossing. */
function around({ over }: Crossing): Box {
  const xs = over.map((o) => o.x / PX);
  const ys = over.map((o) => o.y / PX);
  return {
    minX: Math.min(...xs) - 3,
    minY: Math.min(...ys) - 3,
    maxX: Math.max(...xs) + 3,
    maxY: Math.max(...ys) + 3,
  };
}
