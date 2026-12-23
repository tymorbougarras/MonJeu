/**
 * Where the borders have to be worked out again, by squares of the map. Two
 * countries make friends, the cursor goes over another one: only their own
 * land shows it, a few squares out of 500, and what is on screen comes first.
 */

import type { TerrainRect } from "../../types";
import type { Area } from "../influence/InfluenceBoard";
import { SquareGrid } from "./SquareGrid";

/** Side of a square, tiles. */
export const BORDER_SQUARE = 128;
/** How many squares off screen are worked out at each frame. */
export const FAR_SQUARES = 32;
/** How far off screen a border may still show, tiles (border-stamp.frag). */
const EDGE = 3;

export class StaleBorders {
  private readonly squares: SquareGrid;
  /** By country: how many tiles of each square are its own. */
  private readonly lands: (Uint16Array | undefined)[] = [];
  private readonly stale: Uint8Array;
  private waiting = 0;

  constructor(
    private readonly mapW: number,
    private readonly mapH: number,
  ) {
    this.squares = new SquareGrid(mapW, mapH, BORDER_SQUARE);
    this.stale = new Uint8Array(this.squares.count);
  }

  get isEmpty(): boolean {
    return this.waiting === 0;
  }

  /** All of the map will be: no need to tell what changes on it. */
  get isAll(): boolean {
    return this.waiting === this.squares.count;
  }

  /** Counts whose each tile is, all over again; `along` reads a row. */
  recount(along: (y: number, into: Uint16Array) => void): void {
    this.lands.length = 0;
    const row = new Uint16Array(this.mapW);
    for (let y = 0; y < this.mapH; y++) {
      along(y, row);
      for (let x = 0; x < row.length; x++) {
        if (row[x] !== 0) this.landOf(row[x])[this.squares.at(x, y)]++;
      }
    }
  }

  tileTaken(x: number, y: number, from: number, to: number): void {
    const square = this.squares.at(x, y);
    if (from !== 0) this.landOf(from)[square]--;
    if (to !== 0) this.landOf(to)[square]++;
  }

  all(): void {
    this.stale.fill(1);
    this.waiting = this.stale.length;
  }

  /** The tiles up to `reach` away from (x, y). */
  around(x: number, y: number, reach: number): void {
    const { squares, mapW, mapH } = this;
    const first = squares.at(Math.max(0, x - reach), Math.max(0, y - reach));
    const right = squares.at(Math.min(mapW - 1, x + reach), 0) % squares.wide;
    const last = squares.at(0, Math.min(mapH - 1, y + reach));
    const left = first % squares.wide;
    for (let row = first - left; row <= last; row += squares.wide) {
      for (let i = row + left; i <= row + right; i++) this.mark(i);
    }
  }

  /** All that a country owns. */
  country(owner: number): void {
    const land = this.lands[owner];
    if (land === undefined) return;
    for (let i = 0; i < land.length; i++) if (land[i] > 0) this.mark(i);
  }

  /** The land of `owner` that touches the land of `other`. */
  between(owner: number, other: number): void {
    const land = this.lands[owner];
    const next = this.lands[other];
    if (land === undefined || next === undefined) return;
    const { wide, count } = this.squares;
    for (let i = 0; i < count; i++) {
      if (land[i] === 0) continue;
      const x = i % wide;
      if (
        next[i] > 0 ||
        (x > 0 && next[i - 1] > 0) ||
        (x < wide - 1 && next[i + 1] > 0) ||
        (i >= wide && next[i - wide] > 0) ||
        (i + wide < count && next[i + wide] > 0)
      ) {
        this.mark(i);
      }
    }
  }

  /**
   * What to work out now: all that waits in `view`, and a share of the rest.
   * The whole of it when there is no view.
   */
  take(view: Area | null): TerrainRect[] {
    if (this.isEmpty) return [];
    const { stale, squares } = this;
    const near = view === null ? null : this.inView(view);
    let far = FAR_SQUARES;
    const now = new Uint8Array(stale.length);
    for (let i = 0; i < stale.length; i++) {
      if (stale[i] === 0) continue;
      if (near !== null && !near(i) && far-- <= 0) continue;
      now[i] = 1;
      stale[i] = 0;
      this.waiting--;
    }
    return squares.together((i) => now[i] === 1);
  }

  private inView(view: Area): (square: number) => boolean {
    const { wide, tall } = this.squares;
    const at = (tile: number) => Math.floor(tile / BORDER_SQUARE);
    const x0 = Math.max(0, at(view.minX - EDGE));
    const y0 = Math.max(0, at(view.minY - EDGE));
    const x1 = Math.min(wide - 1, at(view.maxX + EDGE));
    const y1 = Math.min(tall - 1, at(view.maxY + EDGE));
    return (i) => {
      const x = i % wide;
      const y = (i - x) / wide;
      return x >= x0 && x <= x1 && y >= y0 && y <= y1;
    };
  }

  private mark(square: number): void {
    if (this.stale[square] === 1) return;
    this.stale[square] = 1;
    this.waiting++;
  }

  private landOf(owner: number): Uint16Array {
    return (this.lands[owner] ??= new Uint16Array(this.squares.count));
  }
}
