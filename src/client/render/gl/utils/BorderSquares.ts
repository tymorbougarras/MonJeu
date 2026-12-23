/**
 * The squares of the map that a border goes through. Borders are thin: drawn
 * over the whole map, nearly all of the screen is looked at for nothing, nine
 * tiles to a pixel from afar.
 */

import { MapChunks } from "./MapChunks";
import { OWNER_MASK } from "./TileCodec";

/** log2 of a square's side, tiles. */
const BITS = 4;
/** Squares looked at again at each frame, among those a border went through. */
const LOOKS = 16;
/** A pixel may show the border of the tile next to its own (border-stamp). */
const NEXT = 1;

export class BorderSquares {
  readonly chunks: MapChunks;
  private cursor = 0;

  constructor(
    private readonly mapW: number,
    private readonly mapH: number,
    /** The state of each tile as the map shows it, row by row. */
    private readonly tiles: () => Uint16Array,
    /** How far inside a country its border may be drawn, tiles. */
    private depth: number,
  ) {
    this.chunks = new MapChunks(mapW, mapH, 0, BITS);
  }

  /** Borders are drawn that much inside a country from now on, tiles. */
  setDepth(depth: number): void {
    if (depth === this.depth) return;
    this.depth = depth;
    this.recount();
  }

  /** Looks for the borders of all the map, over again. */
  recount(): void {
    const { chunks, mapW, mapH } = this;
    // A tile that changes hands makes a border of those next to it.
    chunks.restart(NEXT + this.depth + 1);
    const tiles = this.tiles();
    for (let y = 0; y < mapH; y++) {
      for (let x = 0; x < mapW; x++) {
        if (this.isEdge(tiles, x, y)) chunks.mark(x, y);
      }
    }
  }

  /** The tile at (x, y) changed hands: a border may go through it now. */
  tileTaken(x: number, y: number): void {
    this.chunks.mark(x, y);
  }

  /** Forgets, a few at a time, the squares that the borders have left. */
  tidy(): void {
    const { chunks } = this;
    const count = chunks.across * chunks.down;
    for (let i = 0, looks = 0; i < count && looks < LOOKS; i++) {
      this.cursor = (this.cursor + 1) % count;
      if (!chunks.holds(this.cursor)) continue;
      looks++;
      if (!this.hasEdge(this.cursor)) chunks.release(this.cursor);
    }
  }

  /** Whether a border can be drawn on that square, from in it or beside it. */
  private hasEdge(square: number): boolean {
    const tiles = this.tiles();
    const reach = NEXT + this.depth;
    const cx = square % this.chunks.across;
    const cy = (square - cx) / this.chunks.across;
    const x1 = Math.min(this.mapW, ((cx + 1) << BITS) + reach);
    const y1 = Math.min(this.mapH, ((cy + 1) << BITS) + reach);
    for (let y = Math.max(0, (cy << BITS) - reach); y < y1; y++) {
      for (let x = Math.max(0, (cx << BITS) - reach); x < x1; x++) {
        if (this.isEdge(tiles, x, y)) return true;
      }
    }
    return false;
  }

  /** Whether somebody's land ends here: on another's, on nobody's, at sea. */
  private isEdge(tiles: Uint16Array, x: number, y: number): boolean {
    const { mapW, mapH } = this;
    const at = y * mapW + x;
    const owner = tiles[at] & OWNER_MASK;
    if (owner === 0) return false;
    return (
      x === 0 ||
      y === 0 ||
      x === mapW - 1 ||
      y === mapH - 1 ||
      (tiles[at - 1] & OWNER_MASK) !== owner ||
      (tiles[at + 1] & OWNER_MASK) !== owner ||
      (tiles[at - mapW] & OWNER_MASK) !== owner ||
      (tiles[at + mapW] & OWNER_MASK) !== owner
    );
  }
}
