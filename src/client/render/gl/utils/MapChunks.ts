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
  /** The rectangles of each row of squares, null where they have changed. */
  private readonly rows: (number[] | null)[];
  /** Changes whenever rects() may. */
  version = 0;

  /**
   * @param margin tiles around a tile of the overlay that its shader may
   *   paint too (a rail's line spills over its neighbours)
   * @param bits log2 of a square's side, for squares of another size
   */
  constructor(
    private readonly mapW: number,
    private readonly mapH: number,
    private margin = 0,
    private readonly bits = BITS,
  ) {
    this.across = Math.ceil(mapW / (1 << bits));
    this.down = Math.ceil(mapH / (1 << bits));
    this.held = new Uint8Array(this.across * this.down);
    this.rows = new Array(this.down).fill(null);
  }

  /** The tile at (x, y) holds something. */
  mark(x: number, y: number): void {
    const { margin: m, bits } = this;
    const x1 = Math.min(this.mapW - 1, x + m) >> bits;
    const y1 = Math.min(this.mapH - 1, y + m) >> bits;
    for (let cy = Math.max(0, y - m) >> bits; cy <= y1; cy++) {
      for (let cx = Math.max(0, x - m) >> bits; cx <= x1; cx++) {
        const i = cy * this.across + cx;
        if (this.held[i] === 1) continue;
        this.held[i] = 1;
        this.rows[cy] = null;
        this.version++;
      }
    }
  }

  /** Nothing anywhere, and from now on another margin. */
  restart(margin: number): void {
    this.margin = margin;
    this.held.fill(0);
    this.rows.fill(null);
    this.version++;
  }

  /** Anything may be anywhere. */
  markAll(): void {
    this.held.fill(1);
    this.rows.fill(null);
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
    const { mapW, mapH, margin, across, held, bits } = this;
    const c0 = Math.max(0, fromRow - margin) >> bits;
    const c1 = Math.min(mapH - 1, toRow + margin) >> bits;
    if (c1 < c0) return;
    // Rows of the neighbouring squares can only reach in by the margin.
    const next = new Uint8Array((c1 - c0 + 1) * across);
    const y0 = Math.max(0, (c0 << bits) - margin);
    const y1 = Math.min(mapH - 1, ((c1 + 1) << bits) - 1 + margin);
    // Nearly all of it is empty: gone over four bytes at a time.
    const at = 4 / state.BYTES_PER_ELEMENT;
    const words =
      mapW % at === 0 && state.byteOffset % 4 === 0
        ? new Uint32Array(state.buffer, state.byteOffset, (mapW * mapH) / at)
        : null;
    for (let y = y0; y <= y1; y++) {
      const row = y * mapW;
      const cyFrom = Math.max(c0, Math.max(0, y - margin) >> bits);
      const cyTo = Math.min(c1, (y + margin) >> bits);
      for (let x = 0; x < mapW; x++) {
        if (words !== null && x % at === 0 && words[(row + x) / at] === 0) {
          x += at - 1;
          continue;
        }
        if (state[row + x] === 0) continue;
        const cxTo = Math.min(mapW - 1, x + margin) >> bits;
        for (let cy = cyFrom; cy <= cyTo; cy++) {
          for (let cx = Math.max(0, x - margin) >> bits; cx <= cxTo; cx++) {
            next[(cy - c0) * across + cx] = 1;
          }
        }
      }
    }
    held.set(next, c0 * across);
    this.rows.fill(null, c0, c1 + 1);
    this.version++;
  }

  /** Forgets the squares that hold nothing any more. */
  prune(state: Uint8Array | Uint16Array): void {
    for (let i = 0; i < this.held.length; i++) {
      if (this.held[i] === 1 && this.isEmpty(state, i)) {
        this.release(i);
      }
    }
  }

  /** Whether the square `chunk`, counted by rows, holds something. */
  holds(chunk: number): boolean {
    return this.held[chunk] === 1;
  }

  /** It holds nothing any more. */
  release(chunk: number): void {
    if (this.held[chunk] === 0) return;
    this.held[chunk] = 0;
    this.rows[Math.floor(chunk / this.across)] = null;
    this.version++;
  }

  private isEmpty(state: Uint8Array | Uint16Array, chunk: number): boolean {
    const { mapW, mapH, margin, across, bits } = this;
    const cx = chunk % across;
    const cy = (chunk - cx) / across;
    const x0 = Math.max(0, (cx << bits) - margin);
    const x1 = Math.min(mapW, ((cx + 1) << bits) + margin);
    const y1 = Math.min(mapH, ((cy + 1) << bits) + margin);
    for (let y = Math.max(0, (cy << bits) - margin); y < y1; y++) {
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
      for (const at of (this.rows[cy] ??= this.rowOf(cy))) out.push(at);
    }
    return out;
  }

  private rowOf(cy: number): number[] {
    const { across, bits, held } = this;
    const out: number[] = [];
    const first = cy * across;
    for (let cx = 0; cx < across; cx++) {
      if (held[first + cx] === 0) continue;
      const from = cx;
      while (cx + 1 < across && held[first + cx + 1] === 1) cx++;
      out.push(
        from << bits,
        cy << bits,
        Math.min(this.mapW, (cx + 1) << bits),
        Math.min(this.mapH, (cy + 1) << bits),
      );
    }
    return out;
  }
}
