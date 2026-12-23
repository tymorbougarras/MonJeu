/** The map cut into squares, to work on a few of them and leave the rest. */

import type { TerrainRect } from "../../types";

export class SquareGrid {
  readonly wide: number;
  readonly tall: number;
  /** How many squares there are. */
  readonly count: number;

  constructor(
    readonly mapW: number,
    readonly mapH: number,
    /** Side of a square, tiles. */
    readonly side: number,
  ) {
    this.wide = Math.ceil(mapW / side);
    this.tall = Math.ceil(mapH / side);
    this.count = this.wide * this.tall;
  }

  /** The square of the tile at (x, y). */
  at(x: number, y: number): number {
    return Math.floor(y / this.side) * this.wide + Math.floor(x / this.side);
  }

  /** The squares that `picked` says, put together; none covers another. */
  together(picked: (square: number) => boolean): TerrainRect[] {
    const { wide, tall, side, mapW, mapH } = this;
    const out: TerrainRect[] = [];
    /** Those that end on the row above, by where they begin. */
    let above = new Map<number, TerrainRect>();
    for (let y = 0; y < tall; y++) {
      const here = new Map<number, TerrainRect>();
      for (let x = 0; x < wide; x++) {
        if (!picked(y * wide + x)) continue;
        const from = x;
        while (x < wide && picked(y * wide + x)) x++;
        const w = Math.min(mapW, x * side) - from * side;
        const h = Math.min(mapH, (y + 1) * side) - y * side;
        const over = above.get(from);
        if (over?.w === w) {
          over.h += h;
          here.set(from, over);
          continue;
        }
        const r = { x: from * side, y: y * side, w, h };
        out.push(r);
        here.set(from, r);
      }
      above = here;
    }
    return out;
  }
}
