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
import { type Course, placeOf } from "./Courses";
import type { Flying } from "./Flights";
import { glideAt } from "./Glide";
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

const smooth = (t: number) => {
  const k = Math.min(1, Math.max(0, t));
  return k * k * (3 - 2 * k);
};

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

/** Where a tick is cut: a piece for each half of it, so that they bend with
 *  the plane's way, and one that runs ahead. */
const CUTS = [0.5, 1, AHEAD];

export class Trails {
  /** The ends of the pieces of each thread that grew at the last tick. */
  private last = new Map<number, End[][]>();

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
    const next = new Map<number, End[][]>();
    const cuts = [
      from,
      ...CUTS.map((c) => (c < 1 ? from + (1 - from) * c : c)),
    ];
    const glides = cuts.map((c) => glideAt(c, from));
    for (const { flying: f, course: c } of planes) {
      const threads = THREADS[f.type];
      if (threads === undefined) continue;
      const { length, width } = drawnSize(f.type, 1e4);
      const showing = glides.map((g, i) => ({
        ...placeOf(c, g),
        high: smooth((f.height.at(g) - FROM) / (ALL_FROM - FROM)) * f.there,
        bank: f.bank.at(g),
        at: now + cuts[i] - from,
      }));
      const end = (t: Thread, i: number): End => {
        const { x, y, way, high, bank, at } = showing[i];
        const back = -t.back * length;
        const side = t.side * width * (1 - 0.3 * Math.abs(bank));
        const [cos, sin] = [Math.cos(way), Math.sin(way)];
        const leans =
          t.leaning === 0
            ? 1
            : smooth((Math.abs(bank) - t.leaning) / t.leaning);
        return {
          x: x - 0.5 + back * cos - side * sin,
          y: y - 0.5 + back * sin + side * cos,
          heading: way,
          at,
          strength: t.strength * high * leans,
        };
      };
      const was = f.jumps ? undefined : this.last.get(f.id);
      const ends = threads.map((t) => cuts.map((_, i) => end(t, i)));
      next.set(f.id, ends);
      threads.forEach(({ life, wide }, i) => {
        const [here] = ends[i];
        // Those of the last tick, as far as the plane came.
        const before = was?.[i];
        for (let k = 0; before !== undefined && k < before.length - 1; k++) {
          const a = before[k];
          const last = before[k + 1].at >= now || k === before.length - 2;
          const to = last ? here : before[k + 1];
          const far = Math.hypot(a.x - to.x, a.y - to.y);
          if (a.at < to.at && a.strength + to.strength > 0 && far < LEAP) {
            done({ from: a, to, life, wide });
          }
          if (last) break;
        }
        for (let k = 0; k < cuts.length - 1; k++) {
          const [a, to] = [ends[i][k], ends[i][k + 1]];
          if (a.strength + to.strength > 0)
            growing({ from: a, to, life, wide });
        }
      });
    }
    this.last = next;
  }

  clear(): void {
    this.last.clear();
  }
}
