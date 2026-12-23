/**
 * The white threads planes leave in the sky: which pieces of them there are.
 *
 * Once a tick, each plane adds what it left from where it showed at the last
 * tick to where it shows now, so that the thread is the very way it was seen
 * to go, curves and all; the piece being drawn runs ahead of it, and only
 * shows as the plane goes (ContrailPass.ts). As long as it goes straight on,
 * that piece only grows longer. A piece knows when each of its ends was left
 * there: it fades by the game's time, and stays in a game that is paused.
 */

import {
  UT_BOMBER,
  UT_CARGO_PLANE,
  UT_FIGHTER_JET,
  UT_TRANSPORT_PLANE,
} from "../../types";
import type { Course } from "./Courses";
import type { Flying } from "./Flights";
import { glideAt, mixOf } from "./Glide";
import { drawnSize } from "./UnitLooks";

/** How a plane's threads are. */
interface Thread {
  /** Off its middle, shares of its length and of its width. */
  back: number;
  side: number;
  /** Ticks it lasts, tiles across, 0..1. */
  life: number;
  wide: number;
  strength: number;
  /** Only where it leans this far. */
  leaning: number;
}

const THREADS: Readonly<Record<string, readonly Thread[]>> = {
  // The long white thread of an airliner.
  [UT_CARGO_PLANE]: [
    { back: 0.55, side: 0, life: 23, wide: 0.5, strength: 1, leaning: 0 },
  ],
  // The others leave a little mist off their wing tips when they turn.
  [UT_BOMBER]: tips(0.42, 9),
  [UT_TRANSPORT_PLANE]: tips(0.42, 9),
  [UT_FIGHTER_JET]: tips(0.4, 7),
};

function tips(side: number, life: number): Thread[] {
  return [-1, 1].map((s) => ({
    ...{ back: 0.1, side: side * s, life },
    ...{ wide: 0.5, strength: 0.75, leaning: 0.3 },
  }));
}

/** Longest a thread lasts, ticks. */
export const LONGEST = Math.max(
  ...Object.values(THREADS).flatMap((t) => t.map(({ life }) => life)),
);
/** From this high up on, and all of it from there. */
const FROM = 0.45;
const ALL_FROM = 0.8;
/** How far the piece being drawn runs ahead, ticks: more than ever shows. */
const AHEAD = 2;

const smooth = (t: number) => {
  const k = Math.min(1, Math.max(0, t));
  return k * k * (3 - 2 * k);
};

/** One end of a piece. */
export class End {
  x = 0;
  y = 0;
  /** The way it went there: pieces are cut across it, and join. */
  heading = 0;
  /** When it was left there, ticks. */
  at = 0;
  /** 0..1. */
  strength = 0;

  set({ x, y, heading, at, strength }: End): void {
    this.x = x;
    this.y = y;
    this.heading = heading;
    this.at = at;
    this.strength = strength;
  }
}

/** Takes a piece, whose ends are not to be kept: ticks it lasts, tiles
 *  across. */
export type Takes = (from: End, to: End, life: number, wide: number) => void;

/** Where a tick is cut: a piece for each half of it, so that they bend with
 *  the plane's way, and one that runs ahead. */
const CUTS = [0, 0.5, 1, AHEAD];
const LAST = CUTS.length - 1;
/** A plane that goes straight on leaves one piece for so many ticks, as long
 *  as none of them is further than that from where it was, tiles. */
const STRAIGHT = 6;
const OFF = 0.05;

/** One thread of one plane. */
class Wisp {
  /** Its ends at the cuts of the last tick, and room for the next ones. */
  ends = CUTS.map(() => new End());
  next = CUTS.map(() => new End());
  /** Where the piece that grows began. */
  readonly start = new End();
  /** It is all one piece, from there on. */
  straight = false;
  begun = false;

  constructor(readonly thread: Thread) {}
}

/** Ticks of a thread that are there when its plane comes into view. */
export const WAS = 16;

/** Puts the start of a straight thread so far back. */
function before({ start: a, next }: Wisp): void {
  const b = next[LAST];
  const share = WAS / (b.at - a.at);
  a.x -= (b.x - a.x) * share;
  a.y -= (b.y - a.y) * share;
  a.at -= WAS;
}

/** Whether all of `ends` lie on one line from `a`, gone along evenly. */
function isStraight(a: End, ends: readonly End[]): boolean {
  const b = ends[LAST];
  const ticks = b.at - a.at;
  const vx = (b.x - a.x) / ticks;
  const vy = (b.y - a.y) / ticks;
  for (const e of ends) {
    const t = e.at - a.at;
    if (Math.abs(a.x + vx * t - e.x) > OFF) return false;
    if (Math.abs(a.y + vy * t - e.y) > OFF) return false;
    if (Math.abs(a.strength - e.strength) > OFF) return false;
  }
  return true;
}

export class Trails {
  private readonly wisps = new Map<number, { seen: number; all: Wisp[] }>();
  private steps = 0;
  private done: Takes = () => {};

  /**
   * A tick begins. `now`: the time it is drawn from, ticks; `from`: how far
   * into it that is (TickClock.ts). `done`: pieces that are now as they will
   * stay; `growing`: those that show as their plane goes.
   */
  step(
    planes: readonly { flying: Flying; course: Course }[],
    now: number,
    from: number,
    done: Takes,
    growing: Takes,
  ): void {
    this.done = done;
    this.steps++;
    const cuts = CUTS.map((c) => (c < 1 ? from + (1 - from) * c : c));
    const glides = cuts.map((c) => glideAt(c, from));
    for (const { flying: f, course: c } of planes) {
      const threads = THREADS[f.type];
      if (threads === undefined) continue;
      // Most of the time those off the wing tips don't show.
      const { last, to } = f.bank;
      if (Math.max(Math.abs(last), Math.abs(to)) < threads[0].leaning) continue;
      let known = this.wisps.get(f.id);
      if (known === undefined) {
        known = { seen: 0, all: threads.map((t) => new Wisp(t)) };
        this.wisps.set(f.id, known);
      }
      known.seen = this.steps;
      const { length, width } = drawnSize(f.type, 1e4);
      for (let k = 0; k <= LAST; k++) {
        const g = glides[k];
        const x = mixOf(g, c.lastX, c.lastVx, c.x, c.vx);
        const y = mixOf(g, c.lastY, c.lastVy, c.y, c.vy);
        const way = mixOf(g, c.lastHeading, c.lastTurn, c.heading, c.turn);
        const cos = Math.cos(way);
        const sin = Math.sin(way);
        const bank = Math.abs(f.bank.at(g));
        const high =
          smooth((f.height.at(g) - FROM) / (ALL_FROM - FROM)) * f.there;
        for (let i = 0; i < threads.length; i++) {
          const t = threads[i];
          const back = -t.back * length;
          const side = t.side * width * (1 - 0.3 * bank);
          const leans =
            t.leaning === 0 ? 1 : smooth((bank - t.leaning) / t.leaning);
          const e = known.all[i].next[k];
          e.x = x + back * cos - side * sin;
          e.y = y + back * sin + side * cos;
          e.heading = way;
          e.at = now + cuts[k] - from;
          e.strength = t.strength * high * leans;
        }
      }
      for (let i = 0; i < threads.length; i++) {
        this.go(known.all[i], f.jumps, growing);
      }
    }
    // What a plane that is gone left behind stays a while.
    for (const [id, { seen, all }] of this.wisps) {
      if (seen === this.steps) continue;
      for (const w of all) this.leave(w, w.ends[LAST - 1]);
      this.wisps.delete(id);
    }
  }

  /** What grew during the last tick is done, up to `here`. */
  private leave(w: Wisp, here: End): void {
    if (!w.begun) return;
    if (w.straight) return this.add(w, w.start, here);
    let a = w.start;
    for (let k = 1; k < LAST; k++) {
      const b = w.ends[k];
      if (b.at >= here.at) break;
      this.add(w, a, b);
      a = b;
    }
    this.add(w, a, here);
  }

  private add({ thread }: Wisp, a: End, b: End): void {
    if (a.at < b.at && a.strength + b.strength > 0) {
      this.done(a, b, thread.life, thread.wide);
    }
  }

  /** The next tick of a thread: its ends are in `next`. */
  private go(w: Wisp, jumps: boolean, growing: Takes): void {
    const here = w.next[0];
    const goesOn =
      w.begun &&
      w.straight &&
      !jumps &&
      here.at - w.start.at < STRAIGHT &&
      isStraight(w.start, w.next);
    if (!goesOn) {
      this.leave(w, jumps ? w.ends[LAST - 1] : here);
      w.start.set(here);
      w.straight = isStraight(here, w.next);
      // First seen up there, on its way: it did not begin just now.
      const { leaning } = w.thread;
      if (!w.begun && w.straight && here.strength > 0 && leaning === 0) {
        before(w);
      }
    }
    w.begun = true;
    const { life, wide } = w.thread;
    let a = w.start;
    for (let k = w.straight ? LAST : 1; k <= LAST; k++) {
      const b = w.next[k];
      if (a.strength + b.strength > 0) growing(a, b, life, wide);
      a = b;
    }
    [w.ends, w.next] = [w.next, w.ends];
  }

  clear(): void {
    this.wisps.clear();
  }
}
