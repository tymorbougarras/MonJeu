import { GameMap, TileRef } from "@sovnation/engine-api/game/GameMap";
import { AStarWaterBounded } from "../algorithms/AStar.WaterBounded";
import { MinHeap } from "../algorithms/PriorityQueue";
import { PathFinder } from "../types";

const LAND_BIT = 0x80;
const MAGNITUDE_MASK = 0x1f;

/** Largest box searched to link two stretches of water (tiles). */
const LINK_MAX_AREA = 128 * 128;
/** How far around a gap a link may go: close by first, then wider. */
const LINK_MARGINS = [6, 30] as const;
/** Tiles of water a ship would rather sail than cross one of land. */
const LAND_COST = 20;
/** Out at sea, a straight leg keeps this far from the shore. */
const CLEARANCE = 2;
/** ...but not this close to where it starts and ends (ports, beaches). */
const ENDS = 8;
/** Longest leg drawn straight along a shore or up a river. */
const NEAR_LEG = 24;
/** Corners ahead that a leg may cut to. */
const LOOK_AHEAD = 16;
/** How far along the route a leg is tried first, the longest before. */
const REACHES = [1024, 512, 256, 128, 64, 32, 16] as const;

/**
 * SovNation: the last word on a ship's route, tile by tile on the full map.
 *
 * Routes are searched on the half-size map, where a tile is water as soon as
 * one of its four is, and where the smallest islands are left out. Scaled
 * back up, they ran over the land beside every river and strait and straight
 * through small islands, and crossed the open sea in steps of two tiles.
 *
 * - mend: each stretch over land is replaced by the water beside it, and by
 *   the ponds along the way where a river is broken into pieces;
 * - straighten: legs are pulled tight, one tile at a time, keeping clear of
 *   the shore out at sea.
 *
 * A ship only touches land at the port or beach it leaves and reaches (and
 * where the half-size map joins two waters that never meet). Tiles follow
 * each other side by side, as the callers expect. Terrain only, so every
 * client finds the same route.
 */
export class OpenWaterTransformer implements PathFinder<TileRef> {
  private readonly width: number;
  private readonly height: number;
  private readonly terrain: Uint8Array;
  private readonly linker: AStarWaterBounded;

  constructor(
    private inner: PathFinder<TileRef>,
    map: GameMap,
  ) {
    this.width = map.width();
    this.height = map.height();
    this.terrain = (map as unknown as { terrain: Uint8Array }).terrain;
    this.linker = new AStarWaterBounded(map, LINK_MAX_AREA);
  }

  findPath(from: TileRef | TileRef[], to: TileRef): TileRef[] | null {
    // Most of a ship's trips in open water need no search at all.
    if (typeof from === "number") {
      const leg: TileRef[] = [from];
      if (from !== to && this.leg(from, to, CLEARANCE, leg)) return leg;
    }
    const path = this.inner.findPath(from, to);
    if (path === null || path.length <= 2) return path;
    return this.straighten(this.mend(path));
  }

  private isWater(tile: TileRef): boolean {
    return (this.terrain[tile] & LAND_BIT) === 0;
  }

  /** The same route with each stretch over land taken by water instead. */
  private mend(path: TileRef[]): TileRef[] {
    const out: TileRef[] = [path[0]];
    const last = path.length - 1;
    let from = 0; // index in `path` of the last tile kept
    for (let i = 1; i <= last; i++) {
      const tile = path[i];
      if (i < last && !this.isWater(tile)) continue;
      const here = out[out.length - 1];
      if (tile === here) {
        from = i;
        continue;
      }
      if (this.distance(here, tile) === 1) {
        out.push(tile);
      } else {
        const link = this.link(here, tile);
        // Two waters that never meet: over the land between them.
        const over = link ?? this.ford(here, tile) ?? path.slice(from, i + 1);
        for (let k = 1; k < over.length; k++) out.push(over[k]);
      }
      from = i;
    }
    return out;
  }

  /** A way by water between two tiles close to each other, or null. */
  private link(a: TileRef, b: TileRef): TileRef[] | null {
    const ax = a % this.width;
    const ay = (a - ax) / this.width;
    const bx = b % this.width;
    const by = (b - bx) / this.width;
    for (const margin of LINK_MARGINS) {
      const bounds = {
        minX: Math.max(0, Math.min(ax, bx) - margin),
        maxX: Math.min(this.width - 1, Math.max(ax, bx) + margin),
        minY: Math.max(0, Math.min(ay, by) - margin),
        maxY: Math.min(this.height - 1, Math.max(ay, by) + margin),
      };
      const link = this.linker.searchBounded(a, b, bounds);
      if (link !== null) return link;
    }
    return null;
  }

  /**
   * A way between two waters that never meet, over as little land as can be:
   * from pond to pond, where the half-size map saw one river. Null when they
   * are too far apart to look.
   */
  private ford(a: TileRef, b: TileRef): TileRef[] | null {
    const w = this.width;
    const margin = LINK_MARGINS[0];
    const ax = a % w;
    const ay = (a - ax) / w;
    const bx = b % w;
    const by = (b - bx) / w;
    const minX = Math.max(0, Math.min(ax, bx) - margin);
    const minY = Math.max(0, Math.min(ay, by) - margin);
    const across = Math.min(w - 1, Math.max(ax, bx) + margin) - minX + 1;
    const down =
      Math.min(this.height - 1, Math.max(ay, by) + margin) - minY + 1;
    if (across * down > LINK_MAX_AREA) return null;
    const goal = (by - minY) * across + (bx - minX);
    const start = (ay - minY) * across + (ax - minX);
    const cost = new Int32Array(across * down).fill(0x7fffffff);
    const cameFrom = new Int32Array(across * down).fill(-1);
    const queue = new MinHeap(across * down * 4);
    cost[start] = 0;
    queue.push(start, 0);
    while (!queue.isEmpty()) {
      const at = queue.pop();
      if (at === goal) break;
      const x = at % across;
      const y = (at - x) / across;
      for (let side = 0; side < 4; side++) {
        const nx = side === 0 ? x - 1 : side === 1 ? x + 1 : x;
        const ny = side === 2 ? y - 1 : side === 3 ? y + 1 : y;
        if (nx < 0 || ny < 0 || nx >= across || ny >= down) continue;
        const next = ny * across + nx;
        const water = this.isWater((ny + minY) * w + nx + minX);
        const total = cost[at] + (water ? 1 : LAND_COST);
        if (total >= cost[next]) continue;
        cost[next] = total;
        cameFrom[next] = at;
        queue.push(next, total);
      }
    }
    const out: TileRef[] = [];
    for (let at = goal; at !== -1; at = cameFrom[at]) {
      const x = at % across;
      out.push(((at - x) / across + minY) * w + x + minX);
    }
    return out.reverse();
  }

  /** The same route with its legs pulled tight. */
  private straighten(path: TileRef[]): TileRef[] {
    // The corners of the route.
    const corners: TileRef[] = [path[0]];
    const last = path.length - 1;
    let at = 0;
    while (at < last) {
      let to = this.farthest(path, at, last, CLEARANCE);
      if (to <= at + 1) {
        to = this.farthest(path, at, Math.min(last, at + NEAR_LEG), 0);
      }
      at = Math.max(to, at + 1);
      corners.push(path[at]);
    }
    // Going round a point the half-size map cut through leaves a way there
    // and back: cut from corner to corner.
    const out: TileRef[] = [path[0]];
    const end = corners.length - 1;
    for (let i = 0; i < end;) {
      let next = Math.min(end, i + LOOK_AHEAD);
      while (
        next > i + 1 &&
        !this.leg(corners[i], corners[next], CLEARANCE, out)
      ) {
        next--;
      }
      // Over land only where the route had no other way: tiles side by side.
      if (next === i + 1 && !this.leg(corners[i], corners[next], 0, out)) {
        out.push(corners[next]);
      }
      i = next;
    }
    return out;
  }

  /** The farthest tile of the route, up to `hi`, in a straight leg from `at`. */
  private farthest(
    path: TileRef[],
    at: number,
    hi: number,
    clearance: number,
  ): number {
    // What hides a tile close by often leaves a farther one in sight.
    let lo = at + 1;
    let found = at;
    for (const reach of REACHES) {
      if (at + reach > hi) continue;
      if (this.leg(path[at], path[at + reach], clearance, null)) {
        found = at + reach;
        lo = found + 1;
        break;
      }
      hi = at + reach - 1;
    }
    while (lo <= hi) {
      const mid = (lo + hi) >>> 1;
      if (this.leg(path[at], path[mid], clearance, null)) {
        found = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    return found;
  }

  /**
   * Whether the straight line from `from` to `to` stays on water, its ends
   * aside, `clearance` tiles off the shore (less near its ends). Its tiles
   * after `from`, side by side, are added to `into`; those of a line that is
   * refused are taken back.
   */
  private leg(
    from: TileRef,
    to: TileRef,
    clearance: number,
    into: TileRef[] | null,
  ): boolean {
    const w = this.width;
    const x1 = to % w;
    const y1 = (to - x1) / w;
    let x = from % w;
    let y = (from - x) / w;
    const dx = Math.abs(x1 - x);
    const dy = Math.abs(y1 - y);
    const sx = x < x1 ? 1 : -1;
    const sy = y < y1 ? 1 : -1;
    const kept = into?.length ?? 0;
    const total = dx + dy;
    // Whichever axis is behind on the line moves: an even staircase.
    let gone = 0;
    let goneX = 0;
    let goneY = 0;
    while (gone < total) {
      const alongX = (2 * goneX + 1) * dy;
      const alongY = (2 * goneY + 1) * dx;
      if (goneY === dy || (goneX < dx && alongX <= alongY)) {
        x += sx;
        goneX++;
      } else {
        y += sy;
        goneY++;
      }
      gone++;
      const tile = y * w + x;
      if (gone < total) {
        const byte = this.terrain[tile];
        const need = gone < ENDS || total - gone < ENDS ? 0 : clearance;
        if ((byte & LAND_BIT) !== 0 || (byte & MAGNITUDE_MASK) < need) {
          if (into !== null) into.length = kept;
          return false;
        }
      }
      into?.push(tile);
    }
    return true;
  }

  private distance(a: TileRef, b: TileRef): number {
    const ax = a % this.width;
    const bx = b % this.width;
    return (
      Math.abs(ax - bx) +
      Math.abs((a - ax) / this.width - (b - bx) / this.width)
    );
  }
}
