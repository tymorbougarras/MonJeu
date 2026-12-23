/**
 * Where every unit is DRAWN, which is not quite the tile the game has it on.
 *
 * The game walks a grid: a ship crossing the sea on a slant goes two tiles
 * north, two tiles east, and so on, once a tick. Drawn as it is, it climbs
 * stairs and its bow swings at every step. Here its place is the mean of its
 * last few tiles, and its heading the way from the few before those: on any
 * steady slant both are exact, so it goes straight; at a bend it takes the
 * curve. Once it stops, it comes to rest on its very tile. Ships are heavier:
 * they are steered (engine-lib/sea/Helm.ts), those of a fleet by the game
 * itself, which tells where their hull is: that is where they are drawn.
 *
 * Whatever is drawn on or around a unit (its wake, its fire, its health, its
 * selection) goes by its course too, or it would dance around it.
 */

import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import type { ShipHull } from "@sovnation/engine-api/game/GameUpdates";
import { Helm, type Hull } from "@sovnation/engine-lib/sea/Helm";
import { HULLS } from "@sovnation/engine-lib/sea/Hulls";
import { SeaLanes } from "@sovnation/engine-lib/sea/SeaLanes";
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
  lastX: number;
  lastY: number;
  /** Radians, y down. */
  heading: number;
  lastHeading: number;
  /** What steers it: ships only. */
  helm?: Helm;
}

interface Gait {
  /** Its place is the mean of this many ticks: those it takes to go up one of
   *  the stairs of the pathfinder, which are two tiles high. */
  over: number;
  /** Radians it turns by in a tick, at the most. */
  turn: number;
  hull?: Hull;
}

const afloat = (type: keyof typeof HULLS): Gait => ({
  over: 0,
  turn: 0,
  hull: HULLS[type],
});

const ALOFT = 3;
const GAITS: Readonly<Record<string, Gait>> = {
  [UT_TRANSPORT]: afloat(UnitType.TransportShip),
  [UT_TRADE_SHIP]: afloat(UnitType.TradeShip),
  [UT_WARSHIP]: afloat(UnitType.Warship),
  [UT_SUBMARINE]: afloat(UnitType.Submarine),
  [UT_AIRCRAFT_CARRIER]: afloat(UnitType.AircraftCarrier),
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
/** A unit that is further than this from its last tile didn't travel... */
const LEAP = 90;
/** ...but a ship of a fleet sent back at full speed, that turns round and
 *  waits for the others to do so, may be far behind. */
const LEFT_BEHIND = 170;
/** Ticks out of sight after which where it was tells nothing. */
const LOST = 10;
/** Ticks between two sweeps of what is known of units that are gone. */
const FORGETS_EVERY = 50;

const TAU = Math.PI * 2;

/** The same angle, less than half a turn from zero. */
export function shortWay(angle: number): number {
  return angle - Math.round(angle / TAU) * TAU;
}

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
  readonly helm?: Helm;

  constructor(
    readonly gait: Gait | undefined,
    lanes: SeaLanes,
  ) {
    if (gait?.hull !== undefined) this.helm = new Helm(gait.hull, lanes);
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
    this.helm?.rest(x, y);
    const over = this.xs.length / 2;
    this.oldX = this.newX = x * over;
    this.oldY = this.newY = y * over;
    this.still = this.xs.length;
  }

  step(x: number, y: number, { over, turn }: Gait, hull?: ShipHull): void {
    const { xs, ys, at } = this;
    const kept = over * 2;
    this.lastX = this.x;
    this.lastY = this.y;
    this.lastHeading = this.heading;
    const { helm } = this;
    if (helm !== undefined) {
      const wasAimed = helm.isAimed;
      if (hull === undefined) helm.steer(x, y, this.tick);
      else helm.put(hull.x, hull.y, hull.heading, this.tick);
      this.x = helm.x;
      this.y = helm.y;
      this.heading = helm.heading;
      if (!wasAimed) this.lastHeading = this.heading;
      return;
    }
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
    if (Math.abs(this.x - lastX) + Math.abs(this.y - this.lastY) > LEAP) {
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
  private readonly lanes = new SeaLanes();

  constructor(private readonly mapW: number) {}

  /** Where the land is, that no ship is drawn sailing over. */
  setShores(isLand: (x: number, y: number) => boolean): void {
    this.lanes.setShores(isLand);
  }

  /** How this unit is drawn during the tick that begins; once a tick. */
  step(u: UnitState, tick: number): Course {
    let t = this.tracks.get(u.id);
    const isNew = t === undefined;
    if (t === undefined) {
      t = new Track(GAITS[u.unitType], this.lanes);
      this.tracks.set(u.id, t);
    } else if (t.tick === tick) return t;
    const lost = tick - t.tick > LOST;
    t.tick = tick;
    this.tick = tick;
    if (t.gait === undefined) {
      t.follow(u, this.mapW);
      return t;
    }
    const x = u.pos % this.mapW;
    const y = (u.pos - x) / this.mapW;
    if (isNew || lost) {
      const lastX = u.lastPos % this.mapW;
      t.rest(lastX, (u.lastPos - lastX) / this.mapW);
    }
    const leap = t.helm === undefined ? LEAP : LEFT_BEHIND;
    if (Math.abs(x - t.x) + Math.abs(y - t.y) > leap) t.rest(x, y);
    t.step(x, y, t.gait, u.hull);
    return t;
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
