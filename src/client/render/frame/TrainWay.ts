/**
 * The way a train takes along its rails: the lines of the railroads it goes
 * over, one after the other (RailLine.ts), driven rather than joined up.
 *
 * Two railroads meet in a station at any angle, and a train that came in by
 * one would turn on the spot to leave by the other: there its way is a wide
 * bend from the one to the other. Everywhere else it is on its rails to the
 * hair. Where it would all but turn back there is no such bend: it goes into
 * the station, and comes out again on the other side. The same where the next
 * railroad doesn't begin where the last one ends, for a station that joined it
 * a little further on: a train never leaves its rails.
 */

import { measure, type RailLine } from "./RailLine";

export interface TrainWay extends RailLine {
  /** How far along it each stop is, tiles. */
  readonly stands: Float32Array;
  /** The points from which it goes on out of a station it went into. */
  readonly doors: readonly number[];
}

/** Tiles from one point of the way to the next. */
const STEP = 0.5;
/** Tiles before and after a station that it takes to go over to the next
 *  railroad: straight on, and for the sharpest turn. */
const EASY = 4;
const SHARP = 8;
/** The points on both sides that each is the mean of there, twice over: it
 *  eases into its bends. */
const EASE = 4;
/** How far past where it sees a stop that stop may be, tiles. */
const PAST = 9;
/** Cosine of the turn from which it goes in and out, and over how many tiles
 *  that turn is taken. */
const MOST = (105 * Math.PI) / 180;
const BACK = Math.cos(MOST);
const OVER = 6;
/** Tiles from one railroad to the next that no train crosses in the open. */
const GAP = 1.6;

/** Between the points 1 and 2 of four, as round as the four are. */
function round(p0: number, p1: number, p2: number, p3: number, k: number) {
  const a = (p2 - p0) / 2;
  const b = (p3 - p1) / 2;
  const k2 = k * k;
  const k3 = k2 * k;
  return (
    p1 * (2 * k3 - 3 * k2 + 1) +
    a * (k3 - 2 * k2 + k) +
    p2 * (3 * k2 - 2 * k3) +
    b * (k3 - k2)
  );
}

/** The place `s` tiles along a line, between its points `a` and `b`. */
function on({ xs, ys, at }: RailLine, s: number, a: number, b: number) {
  const lo = before(at, s, a, b);
  const hi = Math.min(b, lo + 1);
  const gap = at[hi] - at[lo];
  const k = gap > 0 ? Math.max(0, Math.min(1, (s - at[lo]) / gap)) : 0;
  const o = Math.max(a, lo - 1);
  const e = Math.min(b, hi + 1);
  return {
    x: round(xs[o], xs[lo], xs[hi], xs[e], k),
    y: round(ys[o], ys[lo], ys[hi], ys[e], k),
  };
}

function before(at: Float32Array, s: number, a: number, b: number): number {
  let lo = a;
  let hi = b;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (at[mid] <= s) lo = mid;
    else hi = mid;
  }
  return lo;
}

/** Which way a line goes from `s` to `t` tiles along it. */
function wayOf(line: RailLine, s: number, t: number, a: number, b: number) {
  const p = on(line, s, a, b);
  const q = on(line, t, a, b);
  return Math.atan2(q.y - p.y, q.x - p.x);
}
const turnOf = (from: number, to: number) =>
  Math.atan2(Math.sin(to - from), Math.cos(to - from));

/** Makes each value from `from` to `to` the mean of those around it, as many
 *  as `reach` says. */
function ease(
  v: Float64Array,
  from: number,
  to: number,
  reach: Uint8Array,
): void {
  const was = v.slice(from, to + 1);
  for (let i = from; i <= to; i++) {
    const r = Math.min(reach[i], i - from, to - i);
    if (r === 0) continue;
    let sum = 0;
    for (let k = i - r; k <= i + r; k++) sum += was[k - from];
    v[i] = sum / (2 * r + 1);
  }
}

/** From point `a` of a line to its point `b`, right on it but where one
 *  railroad ends and the next begins, at the points `joins`. `looks`: how far
 *  along the line each point is. */
function drive(line: RailLine, a: number, b: number, joins: readonly number[]) {
  const [begins, ends] = [line.at[a], line.at[b]];
  const n = Math.max(1, Math.round((ends - begins) / STEP));
  const step = (ends - begins) / n;
  const xs = new Float64Array(n + 1);
  const ys = new Float64Array(n + 1);
  const looks = new Float64Array(n + 1);
  // As on() has it, for a thousand points at once.
  const { xs: px, ys: py, at } = line;
  let lo = a;
  for (let i = 0; i <= n; i++) {
    const s = begins + step * i;
    while (lo < b - 1 && at[lo + 1] <= s) lo++;
    const hi = Math.min(b, lo + 1);
    const gap = at[hi] - at[lo];
    const k = gap > 0 ? Math.max(0, Math.min(1, (s - at[lo]) / gap)) : 0;
    const o = Math.max(a, lo - 1);
    const e = Math.min(b, hi + 1);
    xs[i] = round(px[o], px[lo], px[hi], px[e], k);
    ys[i] = round(py[o], py[lo], py[hi], py[e], k);
    looks[i] = s;
  }
  const reach = new Uint8Array(n + 1);
  joins.forEach((i, k) => {
    const s = line.at[i];
    // Never as far as the next one.
    const room = Math.min(
      k > 0 ? (s - line.at[joins[k - 1]]) / 2 : s - begins,
      k + 1 < joins.length ? (line.at[joins[k + 1]] - s) / 2 : ends - s,
    );
    const bend = turnOf(
      wayOf(line, s - Math.min(OVER, room), s, a, b),
      wayOf(line, s, s + Math.min(OVER, room), a, b),
    );
    const far = EASY + (SHARP - EASY) * Math.min(1, Math.abs(bend) / MOST);
    const r = Math.min(far, room);
    if (r < STEP) return;
    // A bend that leaves one railroad and comes to the next along them.
    const p = on(line, s - r, a, b);
    const q = on(line, s + r, a, b);
    const out = wayOf(line, s - r - 1, s - r + 1, a, b);
    const into = wayOf(line, s + r - 1, s + r + 1, a, b);
    const turn = Math.min(2.6, Math.abs(turnOf(out, into)));
    const chord = Math.hypot(q.x - p.x, q.y - p.y);
    const pull =
      turn < 0.05
        ? chord / 3
        : (chord * (4 / 3) * Math.tan(turn / 4)) / (2 * Math.sin(turn / 2));
    const [x1, y1] = [p.x + Math.cos(out) * pull, p.y + Math.sin(out) * pull];
    const [x2, y2] = [q.x - Math.cos(into) * pull, q.y - Math.sin(into) * pull];
    const from = Math.max(0, Math.ceil((s - r - begins) / step));
    const to = Math.min(n, Math.floor((s + r - begins) / step));
    for (let j = from; j <= to; j++) {
      const t = (looks[j] - s + r) / (2 * r);
      const u = 1 - t;
      const [k0, k1] = [u * u * u, 3 * u * u * t];
      const [k2, k3] = [3 * u * t * t, t * t * t];
      xs[j] = k0 * p.x + k1 * x1 + k2 * x2 + k3 * q.x;
      ys[j] = k0 * p.y + k1 * y1 + k2 * y2 + k3 * q.y;
    }
    const first = Math.max(0, from - 2 * EASE);
    const end = Math.min(n, to + 2 * EASE);
    for (let j = first; j <= end; j++) {
      const inside = Math.min(j - from, to - j) + EASE;
      reach[j] = Math.max(0, Math.min(EASE, inside));
    }
    for (let k = 0; k < 2; k++) {
      ease(xs, first, end, reach);
      ease(ys, first, end, reach);
    }
  });
  return { xs, ys, looks };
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

/** Whether nothing leads to point `i` of a line: the last railroad ended
 *  elsewhere. */
const breaksAt = ({ xs, ys }: RailLine, i: number) =>
  i > 0 && Math.hypot(xs[i] - xs[i - 1], ys[i] - ys[i - 1]) > GAP;

/** `stops`: at which point of the line each railroad but the first begins,
 *  then how many points it has. */
export function trainWay(line: RailLine, stops: ArrayLike<number>): TrainWay {
  const last = Math.max(0, line.at.length - 1);
  const at = (k: number) => (k < 0 ? 0 : Math.min(last, stops[k]));
  const parts: ReturnType<typeof drive>[] = [];
  let n = 0;
  const doors: number[] = [];
  let from = 0;
  let joins: number[] = [];
  for (let k = 0; k < stops.length; k++) {
    const i = at(k);
    const ends = k === stops.length - 1;
    const breaks = !ends && breaksAt(line, i);
    if (!ends && !breaks && !turnsBack(line, i, at(k - 1), at(k + 1))) {
      joins.push(i);
      continue;
    }
    const to = ends ? i : i - 1;
    if (to <= from) {
      // The tile of the station alone, off the rails it is on.
      if (breaks) from = i;
      continue;
    }
    const part = drive(line, from, to, joins);
    joins = [];
    if (n > 0) doors.push(n);
    parts.push(part);
    n += part.xs.length;
    from = i;
  }

  const xs = new Float32Array(n);
  const ys = new Float32Array(n);
  const looks = new Float64Array(n);
  let done = 0;
  for (const part of parts) {
    xs.set(part.xs, done);
    ys.set(part.ys, done);
    looks.set(part.looks, done);
    done += part.xs.length;
  }
  const way: RailLine = { xs, ys, at: new Float32Array(n) };
  measure(way, doors);
  // It passes a stop where it comes the nearest to it.
  const stands = new Float32Array(stops.length);
  let j = 0;
  for (let k = 0; k < stops.length; k++) {
    const i = at(k);
    while (j < n - 1 && looks[j] < line.at[i]) j++;
    let least = Infinity;
    for (let q = j; q < n && q <= j + PAST / STEP; q++) {
      const d = Math.hypot(xs[q] - line.xs[i], ys[q] - line.ys[i]);
      if (d >= least) continue;
      least = d;
      stands[k] = way.at[q];
    }
    if (i === last && n > 0) stands[k] = way.at[n - 1];
  }
  return { ...way, stands, doors };
}
