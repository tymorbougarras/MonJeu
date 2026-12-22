import type { GameMap, TileRef } from "@sovnation/engine-api/game/GameMap";
import type { Tick } from "@sovnation/engine-api/game/GameTypes";
import { LOST_LAND_TICKS } from "@sovnation/engine-lib/game/InfluenceRules";
import { zBytes, zInt } from "@sovnation/engine-lib/snapshot/SnapshotType";
import { z } from "zod";

/** Land lost in one 8×8 square of the map: one bit per tile. */
interface Square {
  /** Its first four rows, then the last four. */
  low: number;
  high: number;
  /** The last time a tile of it was lost. */
  tick: Tick;
}

/** How often what is too old is forgotten. */
const FORGET_TICKS = 100;
/** Bytes of a square in a save: where, when, which tiles. */
const SAVED_BYTES = 16;

/**
 * SovNation: which land each country lost to another one in the last few
 * minutes, and hasn't taken back. The guerrilla rises there. The conquest
 * ledger only counts tiles; this one knows where they are.
 *
 * It is told of every tile that changes hands (GameImpl.conquer), so it
 * stays small: a bit a tile, a square of 64 at a time, for LOST_LAND_TICKS.
 */
export class LostLand {
  /** Small id of who lost it → square of the map → what was lost there. */
  private byLoser = new Map<number, Map<number, Square>>();

  constructor(private readonly map: GameMap) {}

  /** `loser` lost `tile` to another country. */
  lost(loser: number, tile: TileRef, tick: Tick): void {
    let squares = this.byLoser.get(loser);
    if (squares === undefined) {
      squares = new Map();
      this.byLoser.set(loser, squares);
    }
    const x = this.map.x(tile);
    const y = this.map.y(tile);
    const key = this.key(x, y);
    let square = squares.get(key);
    if (square === undefined) {
      square = { low: 0, high: 0, tick };
      squares.set(key, square);
    }
    square.tick = tick;
    const bit = 1 << (((y & 3) << 3) | (x & 7));
    if ((y & 4) === 0) square.low |= bit;
    else square.high |= bit;
  }

  /** `owner` has `tile` (again): it is no longer lost. */
  regained(owner: number, tile: TileRef): void {
    const squares = this.byLoser.get(owner);
    if (squares === undefined) return;
    const x = this.map.x(tile);
    const y = this.map.y(tile);
    const key = this.key(x, y);
    const square = squares.get(key);
    if (square === undefined) return;
    const bit = 1 << (((y & 3) << 3) | (x & 7));
    if ((y & 4) === 0) square.low &= ~bit;
    else square.high &= ~bit;
    if (square.low === 0 && square.high === 0) squares.delete(key);
  }

  /** Every tile `loser` lost lately within `radius` of `tile`. */
  near(loser: number, tile: TileRef, radius: number, now: Tick): TileRef[] {
    const squares = this.byLoser.get(loser);
    const out: TileRef[] = [];
    if (squares === undefined) return out;
    const x0 = this.map.x(tile);
    const y0 = this.map.y(tile);
    const r2 = radius * radius;
    const top = Math.max(0, y0 - radius) >> 3;
    const bottom = Math.min(this.map.height() - 1, y0 + radius) >> 3;
    const left = Math.max(0, x0 - radius) >> 3;
    const right = Math.min(this.map.width() - 1, x0 + radius) >> 3;
    for (let cy = top; cy <= bottom; cy++) {
      for (let cx = left; cx <= right; cx++) {
        const square = squares.get(this.key(cx << 3, cy << 3));
        if (square === undefined || now - square.tick > LOST_LAND_TICKS) {
          continue;
        }
        for (let i = 0; i < 64; i++) {
          const bits = i < 32 ? square.low : square.high;
          if ((bits & (1 << (i & 31))) === 0) continue;
          const x = (cx << 3) + (i & 7);
          const y = (cy << 3) + (i >> 3);
          const d2 = (x - x0) * (x - x0) + (y - y0) * (y - y0);
          if (d2 <= r2) out.push(this.map.ref(x, y));
        }
      }
    }
    return out;
  }

  /**
   * The middle of each square where `loser` lost land lately, and how many
   * tiles: enough for a nation to choose where to rise.
   */
  squares(loser: number, now: Tick): { tile: TileRef; tiles: number }[] {
    const squares = this.byLoser.get(loser);
    const out: { tile: TileRef; tiles: number }[] = [];
    if (squares === undefined) return out;
    const across = this.across();
    for (const [key, square] of squares) {
      if (now - square.tick > LOST_LAND_TICKS) continue;
      const first = square.low !== 0 ? square.low : square.high;
      const i = 31 - Math.clz32(first) + (square.low !== 0 ? 0 : 32);
      const x = ((key % across) << 3) + (i & 7);
      const y = (Math.floor(key / across) << 3) + (i >> 3);
      out.push({
        tile: this.map.ref(x, y),
        tiles: bits(square.low) + bits(square.high),
      });
    }
    return out;
  }

  /** Lets go of what was lost too long ago. */
  forget(now: Tick): void {
    if (now % FORGET_TICKS !== 0) return;
    for (const [loser, squares] of this.byLoser) {
      for (const [key, square] of squares) {
        if (now - square.tick > LOST_LAND_TICKS) squares.delete(key);
      }
      if (squares.size === 0) this.byLoser.delete(loser);
    }
  }

  isEmpty(): boolean {
    return this.byLoser.size === 0;
  }

  private across(): number {
    return (this.map.width() + 7) >> 3;
  }

  private key(x: number, y: number): number {
    return (y >> 3) * this.across() + (x >> 3);
  }

  snapshot(): LostLandState {
    return [...this.byLoser].map(([loser, squares]) => {
      const bytes = new Uint8Array(squares.size * SAVED_BYTES);
      const view = new DataView(bytes.buffer);
      let at = 0;
      for (const [key, square] of squares) {
        view.setUint32(at, key);
        view.setUint32(at + 4, square.tick);
        view.setInt32(at + 8, square.low);
        view.setInt32(at + 12, square.high);
        at += SAVED_BYTES;
      }
      return { loser, squares: bytes };
    });
  }

  restoreSnapshot(s: LostLandState): void {
    const most = this.across() * ((this.map.height() + 7) >> 3);
    this.byLoser = new Map();
    for (const { loser, squares } of s) {
      const view = new DataView(
        squares.buffer,
        squares.byteOffset,
        squares.byteLength,
      );
      const restored = new Map<number, Square>();
      for (let at = 0; at + SAVED_BYTES <= squares.length; at += SAVED_BYTES) {
        const key = view.getUint32(at);
        if (key >= most) continue;
        restored.set(key, {
          tick: view.getUint32(at + 4),
          low: view.getInt32(at + 8),
          high: view.getInt32(at + 12),
        });
      }
      this.byLoser.set(loser, restored);
    }
  }
}

function bits(n: number): number {
  let count = 0;
  for (let rest = n; rest !== 0; rest &= rest - 1) count++;
  return count;
}

export const LostLandStateSchema = z.array(
  z.object({ loser: zInt(), squares: zBytes() }),
);
export type LostLandState = z.infer<typeof LostLandStateSchema>;
