/**
 * Which squares of the map hold any of an overlay's tiles (rails, trails),
 * so the overlay is drawn over those squares only. A quad over the whole map
 * makes the GPU look at every pixel of the screen to find next to nothing,
 * which is what a PC without a graphics card has the least time for.
 */

/** Side of a square, in tiles. */
export const CHUNK_TILES = 32;
const BITS = 5;

export class MapChunks {
  readonly across: number;
  readonly down: number;
  private readonly held: Uint8Array;
  /** Changes whenever rects() may. */
  version = 0;

  /**
   * @param margin tiles around a tile of the overlay that its shader may
   *   paint too (a rail's line spills over its neighbours)
   */
  constructor(
    private readonly mapW: number,
    private readonly mapH: number,
    private readonly margin = 0,
  ) {
    this.across = Math.ceil(mapW / CHUNK_TILES);
    this.down = Math.ceil(mapH / CHUNK_TILES);
    this.held = new Uint8Array(this.across * this.down);
  }

  /** The tile at (x, y) holds something. */
  mark(x: number, y: number): void {
    const m = this.margin;
    const x1 = Math.min(this.mapW - 1, x + m) >> BITS;
    const y1 = Math.min(this.mapH - 1, y + m) >> BITS;
    for (let cy = Math.max(0, y - m) >> BITS; cy <= y1; cy++) {
      for (let cx = Math.max(0, x - m) >> BITS; cx <= x1; cx++) {
        const i = cy * this.across + cx;
        if (this.held[i] === 1) continue;
        this.held[i] = 1;
        this.version++;
      }
    }
  }

  /** Anything may be anywhere. */
  markAll(): void {
    this.held.fill(1);
    this.version++;
  }

  /**
   * Reads `state` (0 = nothing, row by row) again for the squares that its
   * rows `fromRow` to `toRow` touch, whatever was marked there.
   */
  readRows(
    state: Uint8Array | Uint16Array,
    fromRow = 0,
    toRow = this.mapH - 1,
  ): void {
    const { mapW, mapH, margin, across, held } = this;
    const c0 = Math.max(0, fromRow - margin) >> BITS;
    const c1 = Math.min(mapH - 1, toRow + margin) >> BITS;
    if (c1 < c0) return;
    // Rows of the neighbouring squares can only reach in by the margin.
    const next = new Uint8Array((c1 - c0 + 1) * across);
    const y0 = Math.max(0, (c0 << BITS) - margin);
    const y1 = Math.min(mapH - 1, ((c1 + 1) << BITS) - 1 + margin);
    // Nearly all of it is empty: gone over four bytes at a time.
    const at = 4 / state.BYTES_PER_ELEMENT;
    const words =
      mapW % at === 0 && state.byteOffset % 4 === 0
        ? new Uint32Array(state.buffer, state.byteOffset, (mapW * mapH) / at)
        : null;
    for (let y = y0; y <= y1; y++) {
      const row = y * mapW;
      const cyFrom = Math.max(c0, Math.max(0, y - margin) >> BITS);
      const cyTo = Math.min(c1, (y + margin) >> BITS);
      for (let x = 0; x < mapW; x++) {
        if (words !== null && x % at === 0 && words[(row + x) / at] === 0) {
          x += at - 1;
          continue;
        }
        if (state[row + x] === 0) continue;
        const cxTo = Math.min(mapW - 1, x + margin) >> BITS;
        for (let cy = cyFrom; cy <= cyTo; cy++) {
          for (let cx = Math.max(0, x - margin) >> BITS; cx <= cxTo; cx++) {
            next[(cy - c0) * across + cx] = 1;
          }
        }
      }
    }
    held.set(next, c0 * across);
    this.version++;
  }

  /** Forgets the squares that hold nothing any more. */
  prune(state: Uint8Array | Uint16Array): void {
    for (let i = 0; i < this.held.length; i++) {
      if (this.held[i] === 1 && this.isEmpty(state, i)) {
        this.held[i] = 0;
        this.version++;
      }
    }
  }

  private isEmpty(state: Uint8Array | Uint16Array, chunk: number): boolean {
    const { mapW, mapH, margin, across } = this;
    const cx = chunk % across;
    const cy = (chunk - cx) / across;
    const x0 = Math.max(0, (cx << BITS) - margin);
    const x1 = Math.min(mapW, ((cx + 1) << BITS) + margin);
    const y1 = Math.min(mapH, ((cy + 1) << BITS) + margin);
    for (let y = Math.max(0, (cy << BITS) - margin); y < y1; y++) {
      const row = y * mapW;
      for (let t = row + x0; t < row + x1; t++)
        if (state[t] !== 0) return false;
    }
    return true;
  }

  /**
   * The squares held as rectangles of tiles (x0, y0, x1, y1, end excluded),
   * those side by side in one: they cover each other nowhere, so an overlay
   * blended over them looks the same as over the whole map.
   */
  rects(): number[] {
    const out: number[] = [];
    for (let cy = 0; cy < this.down; cy++) {
      for (let cx = 0; cx < this.across; cx++) {
        if (this.held[cy * this.across + cx] === 0) continue;
        const from = cx;
        while (
          cx + 1 < this.across &&
          this.held[cy * this.across + cx + 1] === 1
        ) {
          cx++;
        }
        out.push(
          from << BITS,
          cy << BITS,
          Math.min(this.mapW, (cx + 1) << BITS),
          Math.min(this.mapH, (cy + 1) << BITS),
        );
      }
    }
    return out;
  }
}
