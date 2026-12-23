/**
 * Where every unit is DRAWN, which is not quite the tile the game has it on.
 *
 * The game walks a grid: a ship crossing the sea on a slant goes two tiles
 * north, two tiles east, and so on, once a tick. Drawn as it is, it climbs
 * stairs and its bow swings at every step. So ships are steered as ships are
 * (engine-lib/sea/Helm.ts), those of a fleet by the game itself, which tells
 * where their hull is: that is where they are drawn. The place of what else
 * goes from tile to tile is the mean of its tiles over a while, weighed so that
 * no stairs are left of it. What sails or flies along a way that is known from
 * the start (MotionPlanResolver) is where it should be, on the mean of what
 * lies behind and ahead of it; the others come a little behind. Once it stops,
 * it comes to rest on its very tile.
 *
 * Its bow follows the way it goes, with some slack: it only turns for a turn,
 * gathers way as it does, and never swings to and fro.
 *
 * Nor do ticks come evenly (TickClock.ts): a course always goes on from the
 * place its unit shows at when one comes, and as fast (Glide.ts), so that
 * nothing ever jumps.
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
  UT_ATOM_BOMB,
  UT_CRUISE_MISSILE,
  UT_EMP_MISSILE,
  UT_HYDROGEN_BOMB,
  UT_MIRV,
  UT_MIRV_WARHEAD,
  type UnitState,
} from "../../types";
import { type Glide, glideAt, type Handover, mixOf, STILL } from "./Glide";

/**
 * Tiles and radians (y down), and how much of them a tick: where a unit shows
 * as a tick comes, and where it is to be at the end of it. In between, see
 * Glide.ts.
 */
export interface Course {
  x: number;
  y: number;
  vx: number;
  vy: number;
  heading: number;
  turn: number;
  lastX: number;
  lastY: number;
  lastVx: number;
  lastVy: number;
  /** Less than half a turn from `heading`. */
  lastHeading: number;
  lastTurn: number;
  /** What steers it: ships only. */
  helm?: Helm;
}

/** Where something is to be at the end of a tick, and how fast it goes. */
export interface Aim extends Pick<
  Course,
  "x" | "y" | "vx" | "vy" | "heading" | "turn"
> {
  /** It is put there: it did not come from where it was. */
  jumps?: boolean;
}

/** What one sees of a unit from the moment a tick comes until the next one is
 *  due: where its middle is, how far it goes meanwhile, which way it points. */
export interface Road {
  x: number;
  y: number;
  dx: number;
  dy: number;
  heading: number;
}

/** The middle of a unit, and which way it points: at that moment. */
export function placeOf(c: Course, g: Glide) {
  return {
    x: mixOf(g, c.lastX, c.lastVx, c.x, c.vx) + 0.5,
    y: mixOf(g, c.lastY, c.lastVy, c.y, c.vy) + 0.5,
    way: mixOf(g, c.lastHeading, c.lastTurn, c.heading, c.turn),
  };
}

/** As the shaders that glide things are told (glide.glsl): twelve numbers. */
export function putCourse(d: Float32Array, o: number, c: Course): void {
  d[o] = c.x;
  d[o + 1] = c.y;
  d[o + 2] = c.vx;
  d[o + 3] = c.vy;
  d[o + 4] = c.lastX;
  d[o + 5] = c.lastY;
  d[o + 6] = c.lastVx;
  d[o + 7] = c.lastVy;
  d[o + 8] = c.heading;
  d[o + 9] = c.turn;
  d[o + 10] = c.lastHeading;
  d[o + 11] = c.lastTurn;
}

/** A way that is known from the start: a tile every so many ticks. */
export interface Way {
  readonly startTick: number;
  readonly ticksPerStep: number;
  readonly path: ArrayLike<number>;
}

/** The tile it is on by then. */
function tileOn({ path, startTick, ticksPerStep }: Way, tick: number): number {
  const step = Math.floor((tick - startTick) / ticksPerStep);
  return path[within(step, 0, path.length - 1)];
}

interface Gait {
  /** Its place is the mean of so many ticks, of the means of so many: stairs
   *  that repeat as often as that, or a whole number of times, are gone. */
  over: readonly [number, number];
  /** Radians it turns by in a tick, at the most. */
  turn: number;
  /** How fast it takes up a turn: share of the way in a tick, about. */
  helm: number;
  /** Ticks back that tell which way it goes. */
  looks: number;
  /** It hits what it is sent at: its way ends there, on time. */
  strikes?: boolean;
}

const MISSILE: Gait = {
  ...{ over: [5, 5], turn: 1, helm: 0.5, looks: 5 },
  strikes: true,
};
const GAITS: Readonly<Record<string, Gait>> = {
  [UT_ATOM_BOMB]: MISSILE,
  [UT_HYDROGEN_BOMB]: MISSILE,
  [UT_MIRV]: MISSILE,
  [UT_MIRV_WARHEAD]: MISSILE,
  [UT_CRUISE_MISSILE]: MISSILE,
  // Slow: a tile more or less is much of its way.
  [UT_EMP_MISSILE]: { ...MISSILE, over: [6, 6] },
};

/** Tiles a tick it must have gone meanwhile to be heading anywhere: a ship
 *  that shuffles on the spot does not spin. */
const UNDER_WAY = 0.3;
/** Ticks ahead that tell it, on a way that is known. */
const LOOKS_OUT = 6;
/** Any move at all tells which way it leaves. */
const LEAVES = 0.01;
/** Radians its way may turn by before its bow does. */
const SLACK = 0.06;
/** A unit that is further than this from its last tile didn't travel. */
const LEAP = 60;
/** Ticks a merchant is behind its pilot, at its pace. */
const AHEAD = 8;
/** Further than this from its tile, it did not sail there. */
const ASTRAY = 30;
/** Ticks out of sight after which where it was tells nothing. */
const LOST = 10;
/** Ticks between two sweeps of what is known of units that are gone. */
const FORGETS_EVERY = 50;
/** What homes in on something (shells, interceptors): how fast it follows, and
 *  how many of its last tiles tell where it goes. */
const CHASES = 0.4;
const VEERS = 0.28;
const TELL = 7;

const TAU = Math.PI * 2;

/** The same angle, less than half a turn from zero. */
export function shortWay(angle: number): number {
  return angle - Math.round(angle / TAU) * TAU;
}

const far = (dx: number, dy: number) => Math.abs(dx) + Math.abs(dy) > LEAP;
/** Math.hypot() takes ten times as long. */
export const span = (x: number, y: number) => Math.sqrt(x * x + y * y);
const within = (v: number, least: number, most: number) =>
  Math.min(most, Math.max(least, v));

/** The weights of a mean of means. */
function weights([a, b]: readonly [number, number]): Float64Array {
  const w = new Float64Array(a + b - 1);
  for (let i = 0; i < a; i++) {
    for (let j = 0; j < b; j++) w[i + j] += 1 / (a * b);
  }
  return w;
}
const WEIGHTS = new Map(
  [...new Set(Object.values(GAITS))].map((g) => [g, weights(g.over)]),
);
/** Of what is placed by something else. */
const NONE = new Float64Array(0);
/** How many of those lie ahead of it, on a way that is known. */
const aheadOf = (w: Float64Array) => (w.length - 1) >> 1;

/**
 * What a few tiles, one a tick, say of where something is and how fast it
 * goes: the straight line that passes nearest to them.
 */
export class Bearing {
  /** The tiles, the last `most` of them, from place `next` round. */
  private readonly xs: Float64Array;
  private readonly ys: Float64Array;
  private next = 0;
  private count = 0;
  /** Their sums, and those of each times how many came before it. Tiles are
   *  whole numbers: nothing is lost however many come and go. */
  private sumX = 0;
  private sumY = 0;
  private armX = 0;
  private armY = 0;
  x = 0;
  y = 0;
  vx = 0;
  vy = 0;

  constructor(private readonly most: number) {
    this.xs = new Float64Array(most);
    this.ys = new Float64Array(most);
  }

  clear(): void {
    this.next = this.count = 0;
    this.sumX = this.sumY = this.armX = this.armY = 0;
  }

  add(x: number, y: number): void {
    const { xs, ys, most, next } = this;
    if (this.count === most) {
      this.sumX -= xs[next];
      this.sumY -= ys[next];
      this.armX -= this.sumX;
      this.armY -= this.sumY;
    } else this.count++;
    xs[next] = x;
    ys[next] = y;
    this.next = (next + 1) % most;
    const n = this.count;
    this.sumX += x;
    this.sumY += y;
    this.armX += (n - 1) * x;
    this.armY += (n - 1) * y;
    // The end of that line, and its slope.
    const middle = (n - 1) / 2;
    const k = n > 1 ? 12 / (n * (n * n - 1)) : 0;
    this.vx = (this.armX - middle * this.sumX) * k;
    this.vy = (this.armY - middle * this.sumY) * k;
    this.x = this.sumX / n + this.vx * middle;
    this.y = this.sumY / n + this.vy * middle;
  }
}

/** Where something shows, which way it points, and how fast both change. */
interface Shown {
  x: number;
  y: number;
  way: number;
  vx: number;
  vy: number;
  turn: number;
}

class Track implements Course {
  x = 0;
  y = 0;
  vx = 0;
  vy = 0;
  heading = 0;
  turn = 0;
  lastX = 0;
  lastY = 0;
  lastVx = 0;
  lastVy = 0;
  lastHeading = 0;
  lastTurn = 0;
  tick = 0;
  /** It lies still, and shows where it lies. */
  atRest = false;
  /** Not known yet: the first way it goes is taken at once. */
  private aimed = false;
  /** The way its bow goes to. */
  private to = 0;
  private readonly weights: Float64Array;
  /** Its last tiles, and its last places: rings. */
  private readonly xs: Float64Array;
  private readonly ys: Float64Array;
  private readonly px: Float64Array;
  private readonly py: Float64Array;
  private at = 0;
  private steps = 0;
  /** Ticks ahead of it that its place is the mean of, too. */
  private ahead = 0;
  /** Ticks it has been on its last tile. */
  private still = 0;
  private bearing: Bearing | null = null;
  helm?: Helm;

  constructor(readonly gait: Gait | undefined) {
    this.weights = gait ? WEIGHTS.get(gait)! : NONE;
    const ring = (n: number) => (n > 0 ? new Float64Array(n) : NONE);
    this.xs = ring(this.weights.length);
    this.ys = ring(this.weights.length);
    this.px = ring(gait?.looks ?? 0);
    this.py = ring(gait?.looks ?? 0);
  }

  /** It is there, and was nowhere else. */
  rest(x: number, y: number, ahead: number): void {
    this.xs.fill(x);
    this.ys.fill(y);
    this.px.fill(x);
    this.py.fill(y);
    this.x = x;
    this.y = y;
    this.vx = this.vy = this.turn = 0;
    this.ahead = ahead;
    this.still = 0;
  }

  /** Its next place: the mean of the tiles around it. */
  step(
    x: number,
    y: number,
    gait: Gait,
    way: Way | undefined,
    mapW: number,
    tick: number,
    /** Ticks since it was last placed: more than one in a game that is
     *  hurried on. */
    ticks: number,
  ): void {
    const { xs, ys, weights: w } = this;
    const n = w.length;
    const before = (this.at + n - 1) % n;
    const moved = xs[before] !== x || ys[before] !== y;
    this.still = moved ? 0 : this.still + 1;
    xs[this.at] = x;
    ys[this.at] = y;
    this.at = (this.at + 1) % n;
    let sumX = 0;
    let sumY = 0;
    const full = aheadOf(w);
    if (way === undefined) {
      // As it comes: nobody knows what lies ahead. It has arrived, mostly.
      if (this.ahead > 0 && this.still % 2 === 1) this.ahead--;
    } else if (this.ahead < full && !moved) this.ahead++;
    let { ahead } = this;
    let all = 1;
    if (gait.strikes) {
      // There on time, and off from where it was launched.
      const left = way
        ? Math.ceil((way.path.length - 1) * way.ticksPerStep) -
          (tick - way.startTick)
        : 0;
      ahead = within(Math.floor(left / ticks), 0, full);
      all = 0;
      for (let k = -ahead; k <= ahead; k++) all += w[full + k];
    }
    const back = gait.strikes ? ahead : n - 1 - ahead;
    const first = gait.strikes ? full : ahead;
    for (let k = 0; k <= back; k++) {
      const i = (this.at - 1 - k + 2 * n) % n;
      sumX += w[first + k] * xs[i];
      sumY += w[first + k] * ys[i];
    }
    let leaves = false;
    for (let k = 1; k <= ahead; k++) {
      let ax = x;
      let ay = y;
      if (way !== undefined) {
        const tile = tileOn(way, tick + k * ticks);
        ax = tile % mapW;
        ay = (tile - ax) / mapW;
      }
      leaves ||= ax !== x || ay !== y;
      sumX += w[first - k] * ax;
      sumY += w[first - k] * ay;
    }
    if (this.still >= n && !leaves) {
      // Nothing but this tile, whatever the sums make of it.
      sumX = x * all;
      sumY = y * all;
    }
    sumX /= all;
    sumY /= all;
    this.vx = sumX - this.x;
    this.vy = sumY - this.y;
    this.x = sumX;
    this.y = sumY;
    this.steer(gait);
  }

  /** Its bow comes round to the way it goes. */
  private steer({ turn, helm, looks, strikes }: Gait): void {
    const k = this.steps++ % looks;
    const wayX = this.x - this.px[k];
    const wayY = this.y - this.py[k];
    this.px[k] = this.x;
    this.py[k] = this.y;
    const gone = span(wayX, wayY);
    if (strikes) {
      if (span(this.vx, this.vy) > LEAVES) {
        this.veer(Math.atan2(this.vy, this.vx), helm);
      }
      return;
    }
    if (gone > (this.aimed ? UNDER_WAY * looks : LEAVES)) {
      const way = Math.atan2(wayY, wayX);
      if (!this.aimed) return this.point(way);
      const off = shortWay(way - this.to);
      if (Math.abs(off) > SLACK) this.to += off - Math.sign(off) * SLACK;
    }
    // Seen by now, whichever way it points.
    if (this.steps > 1) this.aimed = true;
    // Faster and faster, then slower and slower: never past it.
    const left = shortWay(this.to - this.heading);
    this.turn += helm * helm * left - 2 * helm * this.turn;
    this.turn = within(this.turn, -turn, turn);
    if (Math.abs(this.turn) < 1e-5 && Math.abs(left) < 1e-4) this.turn = 0;
    this.heading += this.turn;
  }

  /** It comes into view on a way that is known: it was on it before. */
  cameAlong(way: Way, tick: number, mapW: number): void {
    const { xs, ys, px, py, at, steps } = this;
    const tileAt = (ago: number) => tileOn(way, tick - ago);
    for (let k = 0; k < xs.length; k++) {
      const tile = tileAt(k);
      const i = (at - 1 - k + 2 * xs.length) % xs.length;
      xs[i] = tile % mapW;
      ys[i] = (tile - xs[i]) / mapW;
    }
    for (let k = 0; k < px.length; k++) {
      const tile = tileAt(k);
      const i = (steps - 1 - k + 2 * px.length) % px.length;
      px[i] = tile % mapW;
      py[i] = (tile - px[i]) / mapW;
    }
  }

  /** That is the way it points, as it is first seen. */
  point(way: number): void {
    this.aimed = true;
    this.heading = this.to = way;
    this.turn = 0;
  }

  /** Points where it goes, all but at once. */
  private veer(way: number, helm: number): void {
    const by = this.aimed ? shortWay(way - this.heading) * helm : 0;
    this.heading = this.aimed ? this.heading + by : way;
    this.turn = by;
    this.aimed = true;
  }

  /** It is placed by something else from now on. */
  placed({ x, y, vx, vy, heading, turn }: Aim): void {
    this.x = x;
    this.y = y;
    this.vx = vx;
    this.vy = vy;
    this.heading = heading;
    this.turn = turn;
    this.bearing = null;
  }

  /** What homes in on something: right after its tiles, the angles gone. */
  chase(u: UnitState, mapW: number, isNew: boolean): void {
    const x = u.pos % mapW;
    const y = (u.pos - x) / mapW;
    if (isNew || this.bearing === null || far(x - this.x, y - this.y)) {
      const lastX = u.lastPos % mapW;
      this.bearing = new Bearing(TELL);
      this.bearing.add(lastX, (u.lastPos - lastX) / mapW);
      this.bearing.add(x, y);
      this.x = x;
      this.y = y;
      this.vx = this.bearing.vx;
      this.vy = this.bearing.vy;
    } else {
      const { bearing: b } = this;
      b.add(x, y);
      const k = CHASES;
      this.vx += k * k * (b.x - this.x - this.vx) + 2 * k * (b.vx - this.vx);
      this.vy += k * k * (b.y - this.y - this.vy) + 2 * k * (b.vy - this.vy);
      this.x += this.vx;
      this.y += this.vy;
    }
    if (span(this.vx, this.vy) > LEAVES) {
      this.veer(Math.atan2(this.vy, this.vx), VEERS);
    } else this.turn = 0;
  }

  /** Goes on from where it showed, and as fast. */
  goOnFrom({ x, y, way, vx, vy, turn }: Shown): void {
    this.lastX = x;
    this.lastY = y;
    this.lastVx = vx;
    this.lastVy = vy;
    this.lastHeading = this.heading - shortWay(this.heading - way);
    this.lastTurn = turn;
  }

  /** It was not seen before, or was put there. */
  appear(from: number): void {
    const back = 1 - from;
    this.lastX = this.x - this.vx * back;
    this.lastY = this.y - this.vy * back;
    this.lastVx = this.vx;
    this.lastVy = this.vy;
    this.lastHeading = this.heading - this.turn * back;
    this.lastTurn = this.turn;
  }

  settle(): void {
    this.atRest =
      this.still > this.xs.length + this.px.length &&
      this.xs.length > 0 &&
      this.turn === 0 &&
      this.lastTurn === 0 &&
      Math.abs(this.lastX - this.x) + Math.abs(this.lastY - this.y) < 1e-9;
  }
}

export class Courses {
  private readonly tracks = new Map<number, Track>();
  private tick = -1;
  /** The one that was drawn before it. */
  private before = -1;
  /** What the tick that begins takes over from the last one. */
  private over: Handover = STILL;
  /** The weights of a tick from now. */
  private soon: Glide = [0, 0, 1, 0];

  private readonly lanes = new SeaLanes();

  /** Used over and over: hundreds of units a tick. */
  private readonly shown: Shown = { x: 0, y: 0, way: 0, vx: 0, vy: 0, turn: 0 };

  constructor(private readonly mapW: number) {}

  /** Where the land is, that no ship is drawn sailing over. */
  setShores(isLand: (x: number, y: number) => boolean): void {
    this.lanes.setShores(isLand);
  }

  /** A tick comes: what TickClock.tick() said of it. */
  begin(over: Handover, tick: number): void {
    this.over = over;
    this.before = this.tick;
    this.tick = tick;
    this.soon = glideAt(Math.min(1, over.from + 1), over.from);
  }

  /** How this unit is drawn during the tick that begins; once a tick. `way`:
   *  the one it takes, if that is known. */
  step(u: UnitState, tick: number, way?: Way): Course {
    const hull = HULLS[u.unitType as UnitType];
    if (hull !== undefined) return this.sail(u, hull, tick, way);
    const known = this.tracks.get(u.id);
    if (known?.tick === tick) return known;
    const x = u.pos % this.mapW;
    const y = (u.pos - x) / this.mapW;
    const isNew = known === undefined || !this.goesOn(known);
    const t = isNew ? new Track(GAITS[u.unitType]) : known;
    if (isNew) this.tracks.set(u.id, t);
    const ticks = isNew ? 1 : tick - t.tick;
    t.tick = tick;
    const { gait } = t;
    const leaps = isNew || far(x - t.x, y - t.y);
    if (t.atRest && way === undefined && x === t.x && y === t.y) return t;
    const shown = leaps ? null : this.shownBy(t);
    if (gait === undefined) {
      t.chase(u, this.mapW, isNew);
    } else {
      if (leaps) {
        const lastX = u.lastPos % this.mapW;
        const lastY = (u.lastPos - lastX) / this.mapW;
        const here = far(x - lastX, y - lastY);
        const ahead = way === undefined ? 0 : aheadOf(WEIGHTS.get(gait)!);
        const [fromX, fromY] = here ? [x, y] : [lastX, lastY];
        t.rest(fromX, fromY, ahead);
        if (way) t.cameAlong(way, tick - 2, this.mapW);
        t.step(fromX, fromY, gait, way, this.mapW, tick - 1, 1);
        // In port, it already points to the open sea.
        const out = isNew && way ? this.outOf(way, tick) : null;
        const bow = out ?? (known && this.bowOf(known, x, y, tick));
        if (typeof bow === "number") t.point(bow);
      }
      t.step(x, y, gait, way, this.mapW, tick, ticks);
    }
    if (shown === null) t.appear(this.over.from);
    else t.goOnFrom(shown);
    t.settle();
    return t;
  }

  /** The same for a ship: its helm says where it is to be. */
  private sail(u: UnitState, hull: Hull, tick: number, way?: Way): Course {
    const known = this.tracks.get(u.id);
    if (known?.tick === tick) return known;
    const goesOn = known !== undefined && this.goesOn(known);
    const helm = (goesOn ? known.helm : null) ?? new Helm(hull, this.lanes);
    const jumps = u.hull
      ? this.placeHull(helm, u.hull, goesOn, tick)
      : this.steer(helm, u, goesOn ? undefined : known, tick, way);
    const { x, y, heading, yaw: turn, speed } = helm;
    const [vx, vy] = jumps
      ? [helm.cosine * speed, helm.sine * speed]
      : [x - known!.x, y - known!.y];
    const t = this.put(u.id, { x, y, vx, vy, heading, turn, jumps }, tick);
    t.helm = helm;
    return t;
  }

  /** The game steers it. Whether it was not seen, or not near, before. */
  private placeHull(
    helm: Helm,
    { x, y, heading }: ShipHull,
    goesOn: boolean,
    tick: number,
  ): boolean {
    const jumps = !goesOn || far(x - helm.x, y - helm.y);
    helm.put(x, y, heading, tick);
    return jumps;
  }

  /** The way of a merchant or a barge is known: its pilot is as far ahead on
   *  it as the ship is behind him, so that she is where she should be. */
  private steer(
    helm: Helm,
    u: UnitState,
    before: Track | undefined,
    tick: number,
    way: Way | undefined,
  ): boolean {
    const { mapW } = this;
    const at = (t: number) =>
      way === undefined ? u.pos : tileOn(way, t + AHEAD);
    const pos = at(tick);
    const x = pos % mapW;
    const y = (pos - x) / mapW;
    const sx = u.pos % mapW;
    const sy = (u.pos - sx) / mapW;
    const jumps =
      !helm.isAimed || Math.abs(sx - helm.x) + Math.abs(sy - helm.y) > ASTRAY;
    if (jumps && way !== undefined) {
      const came: [number, number][] = [];
      for (let t = tick - AHEAD * 2; t < tick; t++) {
        const px = at(t) % mapW;
        came.push([px, (at(t) - px) / mapW]);
      }
      helm.cameAlong(came, sx, sy);
      // In port, it already points to the open sea.
      if (!helm.isAimed) {
        const out = this.outOf(way, tick);
        if (out !== null) helm.point(out);
      }
    } else if (jumps) {
      const lastX = u.lastPos % mapW;
      const lastY = (u.lastPos - lastX) / mapW;
      const here = far(sx - lastX, sy - lastY);
      helm.rest(here ? sx : lastX, here ? sy : lastY);
      const bow = before && this.bowOf(before, sx, sy, tick);
      if (typeof bow === "number") helm.point(bow);
    }
    helm.steer(x, y, tick);
    return jumps;
  }

  /** The same, for what is placed by something else (Rails.ts, Flights.ts). */
  place(id: number, aim: Aim, tick: number): Course {
    return this.put(id, aim, tick);
  }

  private put(id: number, aim: Aim, tick: number): Track {
    let t = this.tracks.get(id);
    if (t?.tick === tick) return t;
    const isNew = t === undefined || !this.goesOn(t);
    if (t === undefined) {
      t = new Track(undefined);
      this.tracks.set(id, t);
    }
    const leaps = isNew || aim.jumps === true || far(aim.x - t.x, aim.y - t.y);
    const shown = leaps ? null : this.shownBy(t);
    t.tick = tick;
    t.placed(aim);
    if (shown === null) t.appear(this.over.from);
    else t.goOnFrom(shown);
    return t;
  }

  /** Whether it was drawn right before the tick that begins. Out of view, or
   *  in a replay that is wound back, where it was tells nothing. */
  private goesOn(t: Track): boolean {
    const since = this.tick - this.before;
    return t.tick === this.before && since > 0 && since <= LOST;
  }

  /** Which way a ship goes on that way, over a few ticks around this one. */
  private outOf(way: Way, tick: number): number | null {
    const from = tileOn(way, tick - LOOKS_OUT);
    const to = tileOn(way, tick + LOOKS_OUT);
    const [fx, tx] = [from % this.mapW, to % this.mapW];
    const [dx, dy] = [tx - fx, (to - tx - (from - fx)) / this.mapW];
    return dx === 0 && dy === 0 ? null : Math.atan2(dy, dx);
  }

  /** Which way it still points, seen again at (x, y): nobody knows, if it has
   *  been away for long. */
  private bowOf(t: Track, x: number, y: number, tick: number): number | null {
    const away = tick - t.tick;
    const lies = Math.abs(t.x - x) + Math.abs(t.y - y) < 1;
    return lies || (away > 0 && away <= LOST) ? t.heading : null;
  }

  /** Where it shows as this tick comes, and how fast it goes there. */
  private shownBy(c: Course): Shown {
    const { place, speed } = this.over;
    const out = this.shown;
    out.x = mixOf(place, c.lastX, c.lastVx, c.x, c.vx);
    out.y = mixOf(place, c.lastY, c.lastVy, c.y, c.vy);
    out.way = mixOf(place, c.lastHeading, c.lastTurn, c.heading, c.turn);
    out.vx = mixOf(speed, c.lastX, c.lastVx, c.x, c.vx);
    out.vy = mixOf(speed, c.lastY, c.lastVy, c.y, c.vy);
    out.turn = mixOf(speed, c.lastHeading, c.lastTurn, c.heading, c.turn);
    return out;
  }

  /** What one sees of it during this tick. Of a unit that has just gone:
   *  where it was when it did, and how fast it went. */
  roadOf(unitID: number): Road | undefined {
    const t = this.tracks.get(unitID);
    if (t === undefined) return undefined;
    if (t.tick !== this.tick) {
      // Out of view: nobody saw where it was.
      if (!this.goesOn(t)) return undefined;
      const { x, y, way, vx, vy } = this.shownBy(t);
      return { x: x + 0.5, y: y + 0.5, dx: vx, dy: vy, heading: way };
    }
    const to = placeOf(t, this.soon);
    const { lastX, lastY, heading } = t;
    const [x, y] = [lastX + 0.5, lastY + 0.5];
    return { x, y, dx: to.x - x, dy: to.y - y, heading };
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
