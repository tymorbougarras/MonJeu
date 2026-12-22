import type { GameMap } from "@sovnation/engine-api/game/GameMap";
import type { CoastalStrip } from "@sovnation/engine-lib/game/CoastalBattery";

/**
 * SovNation: the water under the guns of the coastal batteries, as the map
 * draws it. Strips of several batteries along one coast are one: the map is
 * cut in squares, and only those that hold some of that water are kept, one
 * byte a tile.
 */

/** Side of a square, tiles. */
export const GUN_SQUARE = 32;

/** Whose guns, as seen by the person playing. The first one wins a tile. */
export const enum GunSide {
  /** They fire on my ships. */
  Hostile = 1,
  Mine = 2,
  /** An ally's, or those of a country at peace with me: told when asked. */
  Quiet = 3,
}

/** A tile's byte: how far the shore is (1 along it, 0 out of the water under
 *  guns), whether it is on the outer edge, whose guns, and whether a buoy is
 *  moored there. */
export const GUN_RING = 7;
export const GUN_EDGE = 8;
export const GUN_SIDE_SHIFT = 4;
export const GUN_BUOY = 64;
/** In place of the ring: a tile of the shore they defend, on land. */
export const GUN_SHORE = 7;

export interface GunZone {
  /** The battery's. */
  id: number;
  side: GunSide;
  strip: CoastalStrip;
  /** Marks the shore they defend too. */
  shore?: boolean;
}

export interface GunSquare {
  /** Where it is, in squares. */
  x: number;
  y: number;
  /** Its bytes, row by row. Null when it holds nothing any more. */
  tiles: Uint8Array | null;
}

/** What of the map it looks at. */
type Waters = Pick<
  GameMap,
  "isWater" | "isValidCoord" | "ref" | "width" | "height"
>;

/** Two buoys are more than this far apart, tiles along each axis: one every
 *  five tiles or so, at uneven steps. */
const BUOY_GAP = 2;
/** What a square looks at around it, tiles. */
const AROUND = BUOY_GAP + 1;
const ACROSS = GUN_SQUARE + 2 * AROUND;

/** A number of its own for each tile. */
function lot(x: number, y: number): number {
  let h = Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return (h ^ (h >>> 15)) >>> 0;
}

export class GunWaters {
  private zones = new Map<number, GunZone>();
  private readonly squares = new Map<number, GunSquare>();
  private readonly across: number;
  private readonly work = new Uint8Array(ACROSS * ACROSS);

  constructor(private readonly map: Waters) {
    this.across = Math.ceil(map.width() / GUN_SQUARE);
  }

  /** Every square that holds water under guns. */
  all(): GunSquare[] {
    return [...this.squares.values()];
  }

  /** Takes the zones as they are now. Returns the squares that changed. */
  set(zones: readonly GunZone[]): GunSquare[] {
    const next = new Map(zones.map((zone) => [zone.id, zone]));
    const touched = new Set<number>();
    for (const [id, zone] of next) {
      const was = this.zones.get(id);
      if (
        was !== undefined &&
        was.strip === zone.strip &&
        was.side === zone.side &&
        was.shore === zone.shore
      ) {
        continue;
      }
      if (
        was !== undefined &&
        was.strip.survey === zone.strip.survey &&
        was.side === zone.side &&
        was.shore !== true &&
        zone.shore !== true
      ) {
        this.touchDifferences(was.strip, zone.strip, touched);
        continue;
      }
      this.touch(zone.strip, touched);
      if (was !== undefined) this.touch(was.strip, touched);
    }
    for (const [id, was] of this.zones) {
      if (!next.has(id)) this.touch(was.strip, touched);
    }
    this.zones = next;
    const changed: GunSquare[] = [];
    for (const key of touched) {
      const x = key % this.across;
      const y = Math.floor(key / this.across);
      const tiles = this.fill(x, y);
      if (tiles === null) {
        if (this.squares.delete(key)) changed.push({ x, y, tiles });
        continue;
      }
      const square = { x, y, tiles };
      this.squares.set(key, square);
      changed.push(square);
    }
    return changed;
  }

  /** The squares a strip may change: its box, and what looks at it. */
  private touch(strip: CoastalStrip, into: Set<number>): void {
    const { minX, minY, w, h } = strip.survey;
    if (w > 0) this.touchBox(minX, minY, minX + w - 1, minY + h - 1, into);
  }

  /** On a front a coast changes hands tile after tile: only the squares where
   *  two strips along the same shore differ. */
  private touchDifferences(
    was: CoastalStrip,
    now: CoastalStrip,
    into: Set<number>,
  ): void {
    const { minX, minY, w } = now.survey;
    const before = was.rings;
    const after = now.rings;
    for (let at = 0; at < after.length; at++) {
      if (after[at] === before[at]) continue;
      const x = minX + (at % w);
      const y = minY + Math.floor(at / w);
      this.touchBox(x, y, x, y, into);
    }
  }

  private touchBox(
    minX: number,
    minY: number,
    maxX: number,
    maxY: number,
    into: Set<number>,
  ): void {
    const { map } = this;
    const first = (min: number) =>
      Math.floor(Math.max(0, min - AROUND) / GUN_SQUARE);
    const last = (max: number, size: number) =>
      Math.floor(Math.min(size - 1, max + AROUND) / GUN_SQUARE);
    const x0 = first(minX);
    const y0 = first(minY);
    const x1 = last(maxX, map.width());
    const y1 = last(maxY, map.height());
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) into.add(y * this.across + x);
    }
  }

  private fill(sx: number, sy: number): Uint8Array | null {
    const { work } = this;
    const left = sx * GUN_SQUARE - AROUND;
    const top = sy * GUN_SQUARE - AROUND;
    work.fill(0);
    let any = false;
    for (const { side, strip, shore } of this.zones.values()) {
      const { minX, minY, w, h } = strip.survey;
      const x0 = Math.max(left, minX);
      const y0 = Math.max(top, minY);
      const x1 = Math.min(left + ACROSS, minX + w);
      const y1 = Math.min(top + ACROSS, minY + h);
      if (x0 >= x1 || y0 >= y1) continue;
      for (let y = y0; y < y1; y++) {
        let from = (y - minY) * w + x0 - minX;
        let to = (y - top) * ACROSS + x0 - left;
        for (let x = x0; x < x1; x++, from++, to++) {
          const ring = strip.rings[from];
          if (ring === 0) continue;
          any = true;
          const was = work[to];
          if (was === 0) {
            work[to] = (side << GUN_SIDE_SHIFT) | ring;
          } else {
            work[to] =
              (Math.min(was >> GUN_SIDE_SHIFT, side) << GUN_SIDE_SHIFT) |
              Math.min(was & GUN_RING, ring);
          }
        }
      }
      if (shore !== true) continue;
      strip.forEachShore((x, y) => {
        if (x < x0 || y < y0 || x >= x1 || y >= y1) return;
        any = true;
        work[(y - top) * ACROSS + x - left] =
          (side << GUN_SIDE_SHIFT) | GUN_SHORE;
      });
    }
    if (!any) return null;
    this.markEdges(left, top);
    const tiles = new Uint8Array(GUN_SQUARE * GUN_SQUARE);
    let kept = false;
    for (let y = 0; y < GUN_SQUARE; y++) {
      for (let x = 0; x < GUN_SQUARE; x++) {
        const at = (y + AROUND) * ACROSS + x + AROUND;
        const byte = work[at];
        if (byte === 0) continue;
        kept = true;
        const moored = (byte & GUN_EDGE) !== 0 && this.isMoored(at, left, top);
        tiles[y * GUN_SQUARE + x] = moored ? byte | GUN_BUOY : byte;
      }
    }
    return kept ? tiles : null;
  }

  /** Marks the outer edge: open water beside it. */
  private markEdges(left: number, top: number): void {
    const { work, map } = this;
    const isOpen = (x: number, y: number) =>
      work[y * ACROSS + x] === 0 &&
      map.isValidCoord(left + x, top + y) &&
      map.isWater(map.ref(left + x, top + y));
    for (let y = 1; y < ACROSS - 1; y++) {
      for (let x = 1; x < ACROSS - 1; x++) {
        const at = y * ACROSS + x;
        const byte = work[at];
        if (byte === 0 || (byte & GUN_RING) === GUN_SHORE) continue;
        if (
          isOpen(x - 1, y) ||
          isOpen(x + 1, y) ||
          isOpen(x, y - 1) ||
          isOpen(x, y + 1)
        ) {
          work[at] = byte | GUN_EDGE;
        }
      }
    }
  }

  /** Whether that tile of the edge drew the highest lot around it. */
  private isMoored(at: number, left: number, top: number): boolean {
    const x = at % ACROSS;
    const y = (at - x) / ACROSS;
    const mine = lot(left + x, top + y);
    for (let dy = -BUOY_GAP; dy <= BUOY_GAP; dy++) {
      for (let dx = -BUOY_GAP; dx <= BUOY_GAP; dx++) {
        if (
          (this.work[at + dy * ACROSS + dx] & GUN_EDGE) !== 0 &&
          lot(left + x + dx, top + y + dy) > mine
        ) {
          return false;
        }
      }
    }
    return true;
  }
}
