import type { TileRef } from "@sovnation/engine-api/game/GameMap";

/**
 * A mark on a few tiles of a map, asked about far more often than it changes.
 * What costs then is fetching memory: a first look at one bit per 32 tiles
 * (33 KB on the big map, always at hand) settles nearly every question.
 */
export class TileMarks {
  private readonly rough: Uint32Array;
  private fine: Uint32Array | null = null;
  private marked = 0;

  constructor(tiles: number) {
    this.rough = new Uint32Array((tiles >>> 10) + 1);
  }

  has(tile: TileRef): boolean {
    const word = tile >>> 5;
    return (
      (this.rough[word >>> 5] & (1 << (word & 31))) !== 0 &&
      (this.fine![word] & (1 << (tile & 31))) !== 0
    );
  }

  set(tile: TileRef, on: boolean): void {
    if (on === this.has(tile)) return;
    this.fine ??= new Uint32Array(this.rough.length << 5);
    const word = tile >>> 5;
    this.fine[word] ^= 1 << (tile & 31);
    const bit = 1 << (word & 31);
    if (this.fine[word] !== 0) this.rough[word >>> 5] |= bit;
    else this.rough[word >>> 5] &= ~bit;
    this.marked += on ? 1 : -1;
    // With no mark left it is as it was at first, like a restored game's.
    if (this.marked === 0) this.fine = null;
  }
}
