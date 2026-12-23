import { GameMap } from "@sovnation/engine-api/game/GameMap";
import { DebugSpan } from "../../utilities/DebugSpan";
import { PathFinder } from "../types";
import { AStar, AStarAdapter } from "./AStar";

export class AStarRail implements PathFinder<number> {
  private readonly aStar: AStar;
  private readonly components: RailComponents;

  constructor(gameMap: GameMap) {
    const adapter = new RailAdapter(gameMap);
    this.aStar = new AStar({ adapter });
    this.components = new RailComponents(gameMap);
  }

  prepare(): void {
    this.components.prepare();
  }

  findPath(from: number | number[], to: number): number[] | null {
    // A search with no path explores everything the start reaches before it
    // fails: a few milliseconds each on a large map, and a scenario's first
    // tick connects thousands of stations, many across straits.
    if (!this.components.mayConnect(from, to)) return null;
    return DebugSpan.wrap("AStar.Rail:findPath", () =>
      this.aStar.findPath(from, to),
    );
  }
}

const IMPASSABLE = -1;
/** Water far from any shore: no step goes from it to another tile. */
const ALONE = -2;

/** Terrain bytes, as GameMapImpl reads them: land of the greatest magnitude. */
const IMPASSABLE_BITS = 0x9f;
/** Bit 6, shoreline; bit 7, above it, land. */
const SHORELINE_BIT = 0x40;
/** Either of them, in one of four tiles. */
const OPEN_IN_FOUR = 0xc0c0c0c0;

/**
 * Labels the tiles RailAdapter's steps join, so a search that can't succeed
 * is answered without running it. Two passable tiles are of one piece when a
 * step joins them in either direction, so the tiles a search connects always
 * are. Impassable tiles are of none: a search never steps out of one, so a
 * start there reaches nothing, though a goal there can still be stepped into.
 * Relabels after any terrain write.
 */
class RailComponents {
  /** By tile: a run of tiles, or one of the two marks above. */
  private runs: Int32Array | null = null;
  /** By run: another one of the same piece, itself for the piece's root. */
  private parents = new Int32Array(1 << 14);
  /** By run: its last tile. */
  private ends = new Int32Array(1 << 14);
  private count = 0;
  private version = -1;

  constructor(private readonly gameMap: GameMap) {}

  /** Labels the tiles now rather than for the first search. */
  prepare(): void {
    this.current();
  }

  /** False only when the search would find no path. */
  mayConnect(from: number | number[], to: number): boolean {
    const runs = this.current();
    if (runs[to] === IMPASSABLE) return true;
    const goal = this.pieceOf(runs, to);
    if (Array.isArray(from)) {
      return from.some((f) => this.pieceOf(runs, f) === goal);
    }
    return this.pieceOf(runs, from) === goal;
  }

  /** Equal for two tiles of one piece. */
  private pieceOf(runs: Int32Array, tile: number): number {
    const run = runs[tile];
    // Each on its own: told apart by the tile, out of the roots' way.
    if (run === ALONE) return -3 - tile;
    return run < 0 ? run : this.root(run);
  }

  private root(run: number): number {
    const { parents } = this;
    while (parents[run] !== run) {
      parents[run] = parents[parents[run]];
      run = parents[run];
    }
    return run;
  }

  private join(a: number, b: number): void {
    const from = this.root(a);
    const to = this.root(b);
    if (from !== to) this.parents[from] = to;
  }

  private current(): Int32Array {
    const version = this.gameMap.terrainVersion();
    if (this.runs === null || this.version !== version) {
      const { runs } = this;
      this.runs = DebugSpan.wrap("AStar.Rail:components", () =>
        this.label(runs),
      );
      this.version = version;
    }
    return this.runs;
  }

  /**
   * Row by row rather than from tile to tile outwards, and in the terrain
   * itself: walking the whole Earth froze the game for a tenth of a second.
   * Each row in a function of its own: V8 compiles that after a few rows,
   * where it gave up on one loop over all the tiles again and again.
   */
  private label(reuse: Int32Array | null): Int32Array {
    const map = this.gameMap;
    const width = map.width();
    const numTiles = width * map.height();
    const runs = (reuse ?? new Int32Array(numTiles)).fill(ALONE);
    const { terrain } = map as unknown as { terrain: Uint8Array };
    // The open sea, most of the Earth, is skipped four tiles at a time.
    const fours =
      terrain.byteOffset % 4 === 0
        ? new Uint32Array(terrain.buffer, terrain.byteOffset, numTiles >> 2)
        : null;
    this.count = 0;
    for (let row = 0; row < numTiles; row += width) {
      this.labelRow(runs, terrain, fours, row, width);
    }
    for (let run = 0; run < this.count; run++) {
      this.joinAround(runs, run, width, numTiles - width);
    }
    return runs;
  }

  /** Land and shorelines: a step joins any two of them side by side. */
  private labelRow(
    runs: Int32Array,
    terrain: Uint8Array,
    fours: Uint32Array | null,
    row: number,
    width: number,
  ): void {
    const rowEnd = row + width;
    let run = -1;
    let above = -1;
    for (let t = row; t < rowEnd; t++) {
      if (
        (t & 3) === 0 &&
        fours !== null &&
        t + 4 <= rowEnd &&
        (fours[t >> 2] & OPEN_IN_FOUR) === 0
      ) {
        run = -1;
        t += 3;
        continue;
      }
      const byte = terrain[t];
      if (byte < SHORELINE_BIT) {
        run = -1;
        continue;
      }
      if ((byte & IMPASSABLE_BITS) === IMPASSABLE_BITS) {
        runs[t] = IMPASSABLE;
        run = -1;
        continue;
      }
      if (run < 0) {
        run = this.newRun();
        above = -1;
      }
      runs[t] = run;
      this.ends[run] = t;
      const north = row === 0 ? -1 : runs[t - width];
      if (north >= 0 && north !== above) {
        this.join(run, north);
        above = north;
      }
    }
  }

  private newRun(): number {
    const run = this.count++;
    if (run === this.parents.length) {
      this.parents = doubled(this.parents);
      this.ends = doubled(this.ends);
    }
    this.parents[run] = run;
    return run;
  }

  /** The water beside a run, which joins all the runs it touches. */
  private joinAround(
    runs: Int32Array,
    run: number,
    width: number,
    lastRow: number,
  ): void {
    const last = this.ends[run];
    let t = last;
    for (; ; t--) {
      if (t >= width) this.reach(runs, t - width, run);
      if (t < lastRow) this.reach(runs, t + width, run);
      if (t % width === 0 || runs[t - 1] !== run) break;
    }
    if (t % width !== 0) this.reach(runs, t - 1, run);
    if ((last + 1) % width !== 0) this.reach(runs, last + 1, run);
  }

  /** `tile` is one step away from a tile of `run`. */
  private reach(runs: Int32Array, tile: number, run: number): void {
    const there = runs[tile];
    if (there === run) return;
    if (there === ALONE) runs[tile] = run;
    else if (there >= 0) this.join(there, run);
  }
}

function doubled(list: Int32Array): Int32Array<ArrayBuffer> {
  const grown = new Int32Array(list.length * 2);
  grown.set(list);
  return grown;
}

// Exported for tests only
export class RailAdapter implements AStarAdapter {
  private readonly gameMap: GameMap;
  private readonly width: number;
  private readonly height: number;
  private readonly _numNodes: number;
  private readonly waterPenalty = 5;
  private readonly heuristicWeight = 2;
  private readonly directionChangePenalty = 3;

  constructor(gameMap: GameMap) {
    this.gameMap = gameMap;
    this.width = gameMap.width();
    this.height = gameMap.height();
    this._numNodes = this.width * this.height;
  }

  numNodes(): number {
    return this._numNodes;
  }

  maxNeighbors(): number {
    return 4;
  }

  maxPriority(): number {
    const maxCost = 1 + this.waterPenalty + this.directionChangePenalty;
    return this.heuristicWeight * (this.width + this.height) * maxCost;
  }

  neighbors(node: number, buffer: Int32Array): number {
    let count = 0;
    const x = node % this.width;
    const fromShoreline = this.gameMap.isShoreline(node);
    const isImpassable = this.gameMap.isImpassable(node);

    if (node >= this.width) {
      const n = node - this.width;
      if (this.isTraversable(n, fromShoreline, isImpassable))
        buffer[count++] = n;
    }
    if (node < this._numNodes - this.width) {
      const n = node + this.width;
      if (this.isTraversable(n, fromShoreline, isImpassable))
        buffer[count++] = n;
    }
    if (x !== 0) {
      const n = node - 1;
      if (this.isTraversable(n, fromShoreline, isImpassable))
        buffer[count++] = n;
    }
    if (x !== this.width - 1) {
      const n = node + 1;
      if (this.isTraversable(n, fromShoreline, isImpassable))
        buffer[count++] = n;
    }

    return count;
  }

  private isTraversable(
    to: number,
    fromShoreline: boolean,
    isImpassable: boolean,
  ): boolean {
    if (isImpassable) return false;
    const toWater = this.gameMap.isWater(to);
    if (!toWater) return true;
    return fromShoreline || this.gameMap.isShoreline(to);
  }

  cost(from: number, to: number, prev?: number): number {
    const penalized = this.gameMap.isWater(to) || this.gameMap.isShoreline(to);
    let c = penalized ? 1 + this.waterPenalty : 1;

    if (prev !== undefined) {
      const d1 = from - prev;
      const d2 = to - from;
      if (d1 !== d2) {
        c += this.directionChangePenalty;
      }
    }

    return c;
  }

  heuristic(node: number, goal: number): number {
    const nx = node % this.width;
    const ny = (node / this.width) | 0;
    const gx = goal % this.width;
    const gy = (goal / this.width) | 0;
    return this.heuristicWeight * (Math.abs(nx - gx) + Math.abs(ny - gy));
  }
}
