import type { LandStep } from "../LandLog";
import { LAND_COLS, LAND_ROWS, readStep } from "../LandLog";
import type { FilmClock } from "./FilmScript";
import { FILM } from "./FilmTimes";

/**
 * Read once before the film: at each half second, how much land each country
 * has and where its name has the most room. The painter only goes from one
 * sample to the next, so that names and shares glide.
 */

/** Rows of cells a name may be high; its room is known for each. */
export const HEIGHTS = [4, 6, 8, 12, 18, 24] as const;

export interface Spot {
  /** The middle of the widest place it has, in cells. */
  x: number;
  y: number;
  /** Cells free on each side of it, for each of HEIGHTS. */
  room: number[];
}

export interface Sample {
  at: number;
  /** Cells of each country, the greatest first. */
  has: [id: number, cells: number][];
  spots: Map<number, Spot>;
}

export const SAMPLE_S = 0.5;
/** Countries that may be named at once, besides the player's. */
const NAMED = 14;
/** Read by blocks of this many cells a side. */
const B = 2;
const W = LAND_COLS / B;
const H = LAND_ROWS / B;
/** A name is about this many times as wide as high. */
const ASPECT = 4;
/** It stays where it was while it has this part of the best room. */
const LOYAL = 0.72;

export class FilmHistory {
  readonly samples: Sample[] = [];
  private readonly owner = new Uint16Array(LAND_COLS * LAND_ROWS);
  private readonly has = new Map<number, number>();
  private readonly small = new Uint16Array(W * H);
  private readonly left = new Uint16Array(W * H);
  private readonly right = new Uint16Array(W * H);
  private readonly deep = new Float32Array(W * H);
  private done = 0;

  constructor(
    private readonly steps: readonly LandStep[],
    private readonly clock: FilmClock,
    private readonly me: number,
  ) {}

  /** One more sample; false once there are all. */
  next(): boolean {
    const at = FILM.opens + this.samples.length * SAMPLE_S;
    if (at > FILM.chord + 1e-6) return false;
    const { owner, has } = this;
    const tick = this.clock.tickAt(at);
    while (
      this.done < this.steps.length &&
      this.steps[this.done].tick <= tick
    ) {
      readStep(this.steps[this.done++].bytes, owner.length, (from, to, id) => {
        for (let c = from; c < to; c++) {
          const old = owner[c];
          if (old === id) continue;
          owner[c] = id;
          if (old !== 0) has.set(old, has.get(old)! - 1);
          if (id !== 0) has.set(id, (has.get(id) ?? 0) + 1);
        }
      });
    }
    const order = [...has].filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]);
    const wanted = new Set(order.slice(0, NAMED).map(([id]) => id));
    if (this.me !== 0) wanted.add(this.me);
    this.samples.push({ at, has: order, spots: this.rooms(wanted) });
    return true;
  }

  /** Where each has the most room. */
  private rooms(wanted: ReadonlySet<number>): Map<number, Spot> {
    const { owner, small, left, right, deep } = this;
    for (let y = 0, i = 0; y < H; y++) {
      let c = y * B * LAND_COLS + (B >> 1);
      for (let x = 0; x < W; x++, i++, c += B) {
        const under = c + (B >> 1) * LAND_COLS;
        small[i] = owner[c] !== 0 ? owner[c] : owner[under];
      }
      const row = i - W;
      // A name is written over a river, or a lake that isn't too wide.
      for (let x = 1; x < W - 2; x++) {
        const at = row + x;
        if (small[at] !== 0) continue;
        const id = small[at - 1];
        if (id !== 0 && (small[at + 1] === id || small[at + 2] === id)) {
          small[at] = id;
        }
      }
      for (let x = 0; x < W; x++) {
        const at = row + x;
        left[at] = x > 0 && small[at - 1] === small[at] ? left[at - 1] + 1 : 0;
      }
      for (let x = W - 1; x >= 0; x--) {
        const at = row + x;
        right[at] =
          x < W - 1 && small[at + 1] === small[at] ? right[at + 1] + 1 : 0;
      }
    }
    // How deep inside its country each block is, a name's way.
    for (let i = 0; i < deep.length; i++) {
      const wide = Math.min(left[i], right[i]) / ASPECT;
      const up = i >= W && small[i - W] === small[i] ? deep[i - W] + 1 : 0;
      deep[i] = Math.min(wide, up);
    }
    const best = new Map<number, { d: number; i: number }>();
    for (let i = deep.length - 1; i >= 0; i--) {
      const down =
        i < deep.length - W && small[i + W] === small[i] ? deep[i + W] + 1 : 0;
      if (down < deep[i]) deep[i] = down;
      const id = small[i];
      if (id === 0 || !wanted.has(id)) continue;
      const b = best.get(id);
      if (b === undefined) best.set(id, { d: deep[i], i });
      else if (deep[i] > b.d) {
        b.d = deep[i];
        b.i = i;
      }
    }
    const before = this.samples[this.samples.length - 1]?.spots;
    const spots = new Map<number, Spot>();
    for (const [id, { d, i }] of best) {
      let at = i;
      const old = before?.get(id);
      if (old !== undefined) {
        const was = Math.floor(old.y / B) * W + Math.floor(old.x / B);
        if (small[was] === id && deep[was] >= d * LOYAL) at = was;
      }
      spots.set(id, {
        x: ((at % W) + 0.5) * B,
        y: (Math.floor(at / W) + 0.5) * B,
        room: HEIGHTS.map((h) => this.roomAt(at, h)),
      });
    }
    return spots;
  }

  /** Cells free on each side of a block over this many rows of cells. */
  private roomAt(at: number, rows: number): number {
    const { small, left, right } = this;
    const id = small[at];
    const half = Math.round(rows / 2 / B);
    let room = Infinity;
    for (let k = -half; k <= half; k++) {
      const i = at + k * W;
      if (i < 0 || i >= small.length || small[i] !== id) return 0;
      room = Math.min(room, left[i], right[i]);
    }
    return room * B;
  }
}
