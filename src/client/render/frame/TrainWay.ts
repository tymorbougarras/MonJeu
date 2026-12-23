/**
 * The way a train takes along its rails: the lines of the railroads it goes
 * over, one after the other (RailLine.ts), driven rather than joined up.
 *
 * Two railroads meet in a station at any angle, and a train that came in by
 * one would turn on the spot to leave by the other. So its way is that of
 * something that steers for the point of the line a little ahead, and can't
 * turn tighter than so. Where it would all but turn back there is no such
 * way: it goes into the station, and comes out again on the other side.
 */

import { measure, type RailLine } from "./RailLine";

export interface TrainWay extends RailLine {
  /** How far along it each stop is, tiles. */
  readonly stands: Float32Array;
  /** The points from which it goes on out of a station it went into. */
  readonly doors: readonly number[];
}

/** Tiles: from one point of the way to the next, how far ahead it looks along
 *  the line, and its tightest bend. */
const STEP = 0.5;
const AHEAD = 5;
const TIGHTEST = 3;
/** The points on both sides that each is the mean of, twice over: it eases
 *  into its bends. */
const EASE = 4;
/** How far past where it sees a stop that stop may be, tiles. */
const PAST = 9;
/** Cosine of the turn from which it goes in and out, and over how many tiles
 *  that turn is taken. */
const BACK = Math.cos((105 * Math.PI) / 180);
const OVER = 6;

/** Walks along a line from one of its points to another, never back. */
class Walk {
  s: number;
  x: number;
  y: number;

  constructor(
    private readonly line: RailLine,
    private i: number,
    private readonly last: number,
  ) {
    this.s = line.at[i];
    this.x = line.xs[i];
    this.y = line.ys[i];
  }

  get end(): number {
    return this.line.at[this.last];
  }

  go(tiles: number): void {
    const { xs, ys, at } = this.line;
    const s = (this.s = Math.min(this.end, this.s + tiles));
    while (this.i < this.last && at[this.i] < s) this.i++;
    const i = Math.max(1, this.i);
    const gap = at[i] - at[i - 1];
    const k = gap > 0 ? (s - at[i - 1]) / gap : 1;
    this.x = xs[i - 1] + (xs[i] - xs[i - 1]) * k;
    this.y = ys[i - 1] + (ys[i] - ys[i - 1]) * k;
  }
}

/** The mean of each value and its neighbours; the ends stay put. */
function ease(v: number[]): number[] {
  return v.map((_, i) => {
    const r = Math.min(EASE, i, v.length - 1 - i);
    let sum = 0;
    for (let k = i - r; k <= i + r; k++) sum += v[k];
    return sum / (2 * r + 1);
  });
}

/** From point `a` of a line to its point `b`; `looks`: how far along the line
 *  it looks, from each point. */
function drive(line: RailLine, a: number, b: number) {
  const ahead = new Walk(line, a, b);
  const xs = [ahead.x];
  const ys = [ahead.y];
  const looks = [ahead.s];
  let [x, y] = [ahead.x, ahead.y];
  let heading = NaN;
  for (let left = (3 * (ahead.end - ahead.s)) / STEP; left > 0; left--) {
    let far = Math.hypot(ahead.x - x, ahead.y - y);
    while (far < AHEAD && ahead.s < ahead.end) {
      ahead.go(STEP / 2);
      far = Math.hypot(ahead.x - x, ahead.y - y);
    }
    if (far <= AHEAD && ahead.s >= ahead.end) break;
    const to = Math.atan2(ahead.y - y, ahead.x - x);
    if (Number.isNaN(heading)) heading = to;
    const off = Math.atan2(Math.sin(to - heading), Math.cos(to - heading));
    const most = 1 / TIGHTEST;
    const bend =
      Math.cos(off) > 0 ? (2 * Math.sin(off)) / far : Math.sign(off) * most;
    const turn = Math.max(-most, Math.min(most, bend)) * STEP;
    x += Math.cos(heading + turn / 2) * STEP;
    y += Math.sin(heading + turn / 2) * STEP;
    heading += turn;
    xs.push(x);
    ys.push(y);
    looks.push(ahead.s);
  }
  // The last of it, straight in.
  const [toX, toY] = [line.xs[b], line.ys[b]];
  const steps = Math.max(1, Math.round(Math.hypot(toX - x, toY - y) / STEP));
  for (let k = 1; k <= steps; k++) {
    xs.push(x + ((toX - x) * k) / steps);
    ys.push(y + ((toY - y) * k) / steps);
    looks.push(ahead.end);
  }
  return { xs: ease(ease(xs)), ys: ease(ease(ys)), looks };
}

/** Whether a line all but turns back at its point `i`. */
function turnsBack(line: RailLine, i: number, a: number, b: number): boolean {
  const { xs, ys, at } = line;
  let p = i;
  let q = i;
  while (p > a && at[i] - at[p] < OVER) p--;
  while (q < b && at[q] - at[i] < OVER) q++;
  const [ax, ay, bx, by] = [
    xs[i] - xs[p],
    ys[i] - ys[p],
    xs[q] - xs[i],
    ys[q] - ys[i],
  ];
  return ax * bx + ay * by < BACK * Math.hypot(ax, ay) * Math.hypot(bx, by);
}

/** `stops`: at which point of the line each railroad but the first begins,
 *  then how many points it has. */
export function trainWay(line: RailLine, stops: ArrayLike<number>): TrainWay {
  const last = Math.max(0, line.at.length - 1);
  const at = (k: number) => (k < 0 ? 0 : Math.min(last, stops[k]));
  const xs: number[] = [];
  const ys: number[] = [];
  const looks: number[] = [];
  const doors: number[] = [];
  let from = 0;
  for (let k = 0; k < stops.length; k++) {
    const i = at(k);
    const ends = k === stops.length - 1;
    if (!ends && !turnsBack(line, i, at(k - 1), at(k + 1))) continue;
    if (i <= from) continue;
    const part = drive(line, from, i);
    if (xs.length > 0) doors.push(xs.length);
    xs.push(...part.xs);
    ys.push(...part.ys);
    looks.push(...part.looks);
    from = i;
  }

  const way: RailLine = {
    xs: Float32Array.from(xs),
    ys: Float32Array.from(ys),
    at: new Float32Array(xs.length),
  };
  measure(way);
  // It passes a stop where it comes the nearest to it.
  const stands = new Float32Array(stops.length);
  let j = 0;
  for (let k = 0; k < stops.length; k++) {
    const i = at(k);
    while (j < xs.length - 1 && looks[j] < line.at[i]) j++;
    let least = Infinity;
    for (let q = j; q < xs.length && q <= j + PAST / STEP; q++) {
      const d = Math.hypot(xs[q] - line.xs[i], ys[q] - line.ys[i]);
      if (d >= least) continue;
      least = d;
      stands[k] = way.at[q];
    }
    if (i === last && xs.length > 0) stands[k] = way.at[xs.length - 1];
  }
  return { ...way, stands, doors };
}
