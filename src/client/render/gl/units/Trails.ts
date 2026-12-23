/**
 * The white threads planes leave in the sky: which pieces of them there are.
 *
 * Once a tick, each plane adds a piece from where it showed at the last tick
 * to where it shows now, so that the thread is the very way it was seen to go,
 * curves and all; the piece being drawn runs ahead of it, and only shows as
 * the plane goes (ContrailPass.ts). A piece knows when each of its ends was
 * left there: it fades by the game's time, and stays in a game that is paused.
 */

import {
  UT_BOMBER,
  UT_CARGO_PLANE,
  UT_FIGHTER_JET,
  UT_TRANSPORT_PLANE,
} from "../../types";
import type { Course } from "./Courses";
import type { Flying } from "./Flights";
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
    { back: 0.55, side: 0, life: 34, wide: 0.5, strength: 1, leaning: 0 },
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
const AHEAD = 1.5;
/** A plane that went further than that in a tick was put there, tiles. */
const LEAP = 24;

/** One end of a piece. */
interface End {
  x: number;
  y: number;
  /** The way it went there: pieces are cut across it, and join. */
  heading: number;
  /** When it was left there, ticks. */
  at: number;
  /** 0..1. */
  strength: number;
}

export interface Piece {
  from: End;
  to: End;
  life: number;
  wide: number;
}

export class Trails {
  /** Where each thread of each plane was left at the last tick. */
  private last = new Map<number, End[]>();

  /**
   * A tick begins. `now`: the time it is drawn from, ticks; `from`: how far
   * into it that is (TickClock.ts). `done`: pieces that are now as they will
   * stay; `growing`: those that show as their plane goes.
   */
  step(
    planes: readonly { flying: Flying; course: Course }[],
    now: number,
    from: number,
    done: (p: Piece) => void,
    growing: (p: Piece) => void,
  ): void {
    const next = new Map<number, End[]>();
    for (const { flying: f, course: c } of planes) {
      const threads = THREADS[f.type];
      if (threads === undefined) continue;
      const { length, width } = drawnSize(f.type, 1e4);
      const end = (t: Thread, along: number): End => {
        const heading = c.lastHeading + (c.heading - c.lastHeading) * along;
        const height = f.lastHeight + (f.height - f.lastHeight) * along;
        const bank = f.lastBank + (f.bank - f.lastBank) * along;
        const back = -t.back * length;
        const side = t.side * width * (1 - 0.3 * Math.abs(bank));
        const [cos, sin] = [Math.cos(heading), Math.sin(heading)];
        const high = Math.min(1, (height - FROM) / (ALL_FROM - FROM));
        const leans =
          t.leaning === 0 ? 1 : (Math.abs(bank) - t.leaning) / t.leaning;
        return {
          x: c.lastX + (c.x - c.lastX) * along + back * cos - side * sin,
          y: c.lastY + (c.y - c.lastY) * along + back * sin + side * cos,
          heading,
          at: now + along - from,
          strength:
            t.strength *
            Math.max(0, high) *
            Math.max(0, Math.min(1, leans)) *
            f.there,
        };
      };
      const here = threads.map((t) => end(t, from));
      const was = this.last.get(f.id);
      next.set(f.id, here);
      threads.forEach((t, i) => {
        const { life, wide } = t;
        const a = was?.[i];
        if (
          a !== undefined &&
          a.strength + here[i].strength > 0 &&
          Math.hypot(a.x - here[i].x, a.y - here[i].y) < LEAP
        ) {
          done({ from: a, to: here[i], life, wide });
        }
        const to = end(t, AHEAD);
        if (here[i].strength + to.strength > 0) {
          growing({ from: here[i], to, life, wide });
        }
      });
    }
    this.last = next;
  }

  clear(): void {
    this.last.clear();
  }
}
