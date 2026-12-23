/**
 * Where every unit is DRAWN, which is not quite the tile the game has it on.
 *
 * The game walks a grid: a ship crossing the sea on a slant goes two tiles
 * north, two tiles east, and so on, once a tick. Drawn as it is, it climbs
 * stairs and its bow swings at every step. Here its place is the mean of its
 * last few tiles, and its heading the way from the few before those: on any
 * steady slant both are exact, so it goes straight; at a bend it takes the
 * curve. Once it stops, it comes to rest on its very tile.
 *
 * Nor do ticks come evenly (TickClock.ts): a course always goes on from the
 * place its unit shows at when one comes, so that nothing ever jumps.
 *
 * Whatever is drawn on or around a unit (its wake, its fire, its health, its
 * selection) goes by its course too, or it would dance around it.
 */

import {
  UT_AIRCRAFT_CARRIER,
  UT_BOMBER,
  UT_CARGO_PLANE,
  UT_FIGHTER_JET,
  UT_SUBMARINE,
  UT_TRADE_SHIP,
  UT_TRANSPORT,
  UT_TRANSPORT_PLANE,
  UT_WARSHIP,
  type UnitState,
} from "../../types";
import { smoothHeading } from "./UnitLooks";

/** Tiles; between two ticks a unit glides from its last place to its next. */
export interface Course {
  x: number;
  y: number;
  /** Such that it goes on from where it shows: its place a tick ago, but for
   *  what the change of speed or of direction costs. */
  lastX: number;
  lastY: number;
  /** Radians, y down. */
  heading: number;
  lastHeading: number;
}

interface Gait {
  /** Its place is the mean of this many ticks: those it takes to go up one of
   *  the stairs of the pathfinder, which are two tiles high. */
  over: number;
  /** Radians it turns by in a tick, at the most. */
  turn: number;
}

const AFLOAT = 4;
/** These only move every other tick. */
const SLOW = 8;
const ALOFT = 3;
const GAITS: Readonly<Record<string, Gait>> = {
  [UT_TRANSPORT]: { over: AFLOAT, turn: 0.6 },
  [UT_TRADE_SHIP]: { over: AFLOAT, turn: 0.5 },
  [UT_WARSHIP]: { over: AFLOAT, turn: 0.42 },
  [UT_SUBMARINE]: { over: SLOW, turn: 0.36 },
  [UT_AIRCRAFT_CARRIER]: { over: SLOW, turn: 0.24 },
  [UT_CARGO_PLANE]: { over: ALOFT, turn: 0.5 },
  [UT_TRANSPORT_PLANE]: { over: ALOFT, turn: 0.5 },
  [UT_BOMBER]: { over: ALOFT, turn: 0.5 },
  [UT_FIGHTER_JET]: { over: ALOFT, turn: 0.8 },
};

/** Share of the way to its new heading a unit turns in one tick. */
const EASE = 0.4;
/** Tiles it must have gone meanwhile to be heading anywhere: a ship that
 *  shuffles on the spot does not spin. */
const UNDER_WAY = 2.2;
/** Any move at all tells which way it leaves. */
const LEAVES = 0.01;
/** A unit that is further than this from its last tile didn't travel. */
const LEAP = 60;
/** Ticks out of sight after which where it was tells nothing. */
const LOST = 10;
/** Ticks between two sweeps of what is known of units that are gone. */
const FORGETS_EVERY = 50;

const TAU = Math.PI * 2;

/** The same angle, less than half a turn from zero. */
export function shortWay(angle: number): number {
  return angle - Math.round(angle / TAU) * TAU;
}

const far = (dx: number, dy: number) => Math.abs(dx) + Math.abs(dy) > LEAP;

class Track implements Course {
  x = 0;
  y = 0;
  lastX = 0;
  lastY = 0;
  heading = 0;
  lastHeading = 0;
  /** Not known yet: the first way it goes is taken at once. */
  private aimed = false;
  tick = 0;
  /** Its last tiles, twice as many as it takes for its place: a ring. */
  private readonly xs: Float32Array;
  private readonly ys: Float32Array;
  /** Where the oldest one is. */
  private at = 0;
  /** The sums of the older half of the ring, and of the newer. */
  private oldX = 0;
  private oldY = 0;
  private newX = 0;
  private newY = 0;
  /** Ticks it has been on its last tile. */
  private still = 0;

  constructor(readonly gait: Gait | undefined) {
    const kept = gait === undefined ? 0 : gait.over * 2;
    this.xs = new Float32Array(kept);
    this.ys = new Float32Array(kept);
  }

  /** It is there, and was nowhere else. */
  rest(x: number, y: number): void {
    this.xs.fill(x);
    this.ys.fill(y);
    this.x = this.lastX = x;
    this.y = this.lastY = y;
    const over = this.xs.length / 2;
    this.oldX = this.newX = x * over;
    this.oldY = this.newY = y * over;
    this.still = this.xs.length;
  }

  step(x: number, y: number, { over, turn }: Gait): void {
    const { xs, ys, at } = this;
    const kept = over * 2;
    this.lastX = this.x;
    this.lastY = this.y;
    this.lastHeading = this.heading;
    // In port or at anchor, as most are: the whole ring is this very tile.
    const before = (at + kept - 1) % kept;
    this.still = xs[before] === x && ys[before] === y ? this.still + 1 : 0;
    if (this.still >= kept) return;
    // The oldest of the newer half goes over to the older one.
    const half = (at + over) % kept;
    this.oldX += xs[half] - xs[at];
    this.oldY += ys[half] - ys[at];
    this.newX += x - xs[half];
    this.newY += y - ys[half];
    xs[at] = x;
    ys[at] = y;
    this.at = (at + 1) % kept;
    this.x = this.newX / over;
    this.y = this.newY / over;
    const wayX = this.x - this.oldX / over;
    const wayY = this.y - this.oldY / over;
    const gone = Math.hypot(wayX, wayY);
    if (gone < (this.aimed ? UNDER_WAY : LEAVES)) return;
    const target = Math.atan2(wayY, wayX);
    if (!this.aimed) {
      this.aimed = true;
      this.heading = this.lastHeading = target;
      return;
    }
    const swing = shortWay(target - this.heading) * EASE;
    this.heading += Math.max(-turn, Math.min(turn, swing));
  }

  /** Straight from its last tile to this one: trains, missiles, shells. */
  follow(u: UnitState, mapW: number): void {
    const x = u.pos % mapW;
    const lastX = u.lastPos % mapW;
    this.x = x;
    this.y = (u.pos - x) / mapW;
    this.lastX = lastX;
    this.lastY = (u.lastPos - lastX) / mapW;
    if (far(this.x - lastX, this.y - this.lastY)) {
      this.lastX = this.x;
      this.lastY = this.y;
    }
    this.lastHeading = this.heading;
    this.heading = smoothHeading(
      this.aimed ? this.heading : undefined,
      u.lastPos,
      u.pos,
      mapW,
    );
    if (!this.aimed) this.lastHeading = this.heading;
    this.aimed = this.aimed || u.pos !== u.lastPos;
  }
}

export class Courses {
  private readonly tracks = new Map<number, Track>();
  private tick = -1;
  /** How much of the last tick was drawn when this one came, and from where on
   *  this one is (TickClock.ts): all of it, and from its start. */
  private shown = 1;
  private from = 0;

  constructor(private readonly mapW: number) {}

  /** A tick comes: what TickClock.tick() said of it. */
  begin({ shown, from }: { shown: number; from: number }): void {
    this.shown = shown;
    this.from = from;
  }

  /** How this unit is drawn during the tick that begins; once a tick. */
  step(u: UnitState, tick: number): Course {
    let t = this.tracks.get(u.id);
    const isNew = t === undefined;
    if (t === undefined) {
      t = new Track(GAITS[u.unitType]);
      this.tracks.set(u.id, t);
    } else if (t.tick === tick) return t;
    const lost = isNew || tick - t.tick > LOST;
    t.tick = tick;
    this.tick = tick;
    const x = u.pos % this.mapW;
    const y = (u.pos - x) / this.mapW;
    const leaps = !lost && far(x - t.x, y - t.y);
    // Where it shows, and which way.
    const atX = t.lastX + (t.x - t.lastX) * this.shown;
    const atY = t.lastY + (t.y - t.lastY) * this.shown;
    const way = t.lastHeading + (t.heading - t.lastHeading) * this.shown;
    if (t.gait === undefined) {
      t.follow(u, this.mapW);
    } else {
      if (lost) {
        const lastX = u.lastPos % this.mapW;
        t.rest(lastX, (u.lastPos - lastX) / this.mapW);
      }
      if (leaps || far(x - t.x, y - t.y)) t.rest(x, y);
      t.step(x, y, t.gait);
    }
    if (lost || leaps) this.goOn(t, t.lastX, t.lastY, t.lastHeading);
    else this.goOn(t, atX, atY, way);
    return t;
  }

  /** The same, for what is placed by something else (Rails.ts, Flights.ts). */
  place(
    id: number,
    x: number,
    y: number,
    heading: number,
    tick: number,
  ): Course {
    let t = this.tracks.get(id);
    const isNew = t === undefined || tick - t.tick > LOST;
    if (t === undefined) {
      t = new Track(undefined);
      this.tracks.set(id, t);
    } else if (t.tick === tick) return t;
    const leaps = isNew || far(x - t.x, y - t.y);
    const atX = leaps ? x : t.lastX + (t.x - t.lastX) * this.shown;
    const atY = leaps ? y : t.lastY + (t.y - t.lastY) * this.shown;
    const way = leaps
      ? heading
      : t.lastHeading + (t.heading - t.lastHeading) * this.shown;
    t.tick = tick;
    this.tick = tick;
    t.x = x;
    t.y = y;
    t.heading = way + shortWay(heading - way);
    this.goOn(t, atX, atY, way);
    return t;
  }

  /** The tick is drawn from `from` on: that is where it is at (x, y). */
  private goOn(t: Track, x: number, y: number, heading: number): void {
    const k = 1 / (1 - this.from);
    t.lastX = t.x - (t.x - x) * k;
    t.lastY = t.y - (t.y - y) * k;
    t.lastHeading = t.heading - shortWay(t.heading - heading) * k;
  }

  /** How a unit was last drawn, also just after it is gone. */
  of(unitID: number): Course | undefined {
    return this.tracks.get(unitID);
  }

  /** How it is drawn now, if it shows at all. */
  now(unitID: number): Course | undefined {
    const t = this.tracks.get(unitID);
    return t?.tick === this.tick ? t : undefined;
  }

  /** Ends the tick: units that are gone are forgotten, now and then. */
  turn(units: ReadonlyMap<number, UnitState>, tick: number): void {
    if (tick % FORGETS_EVERY !== 0) return;
    for (const [id, t] of this.tracks) {
      // Those of a convoy (influence/convoy.ts) are not among the units.
      if (!units.has(id) && t.tick !== tick) this.tracks.delete(id);
    }
  }
}
