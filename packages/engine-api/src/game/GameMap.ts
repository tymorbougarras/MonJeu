import { Cell, TerrainType } from "./GameTypes";
import { ReadonlyTileSet } from "./ReadViews";

export type TileRef = number;

/** The land across the water that an army walks to from a bank. */
export interface FootCrossings {
  across(bank: TileRef): readonly TileRef[];
}

export interface GameMap {
  ref(x: number, y: number): TileRef;
  isValidRef(ref: TileRef): boolean;
  x(ref: TileRef): number;
  y(ref: TileRef): number;
  cell(ref: TileRef): Cell;
  width(): number;
  height(): number;
  numLandTiles(): number;

  isValidCoord(x: number, y: number): boolean;
  // Terrain getters
  isLand(ref: TileRef): boolean;
  isImpassable(ref: TileRef): boolean;
  isOceanShore(ref: TileRef): boolean;
  isOcean(ref: TileRef): boolean;
  isShoreline(ref: TileRef): boolean;
  magnitude(ref: TileRef): number;
  terrainByte(ref: TileRef): number;
  // Terrain setters
  setWater(ref: TileRef): void;
  /** Bumped every time a land tile turns to water; lets callers cache anything derived from water components. */
  waterVersion(): number;
  /** The version its last change came with, in that part of the map or, when
   *  nobody said where it was, anywhere. */
  waterVersionIn(
    minX: number,
    minY: number,
    maxX: number,
    maxY: number,
  ): number;
  /** Bumped by every terrain write, whatever it changes. */
  terrainVersion(): number;
  /**
   * SovNation: the tiles an open military bridge joins to `ref`, over the
   * water between them, and those an army walks to over the ice or the bed of
   * a dry river; none for nearly every tile. Where armies pass, these count
   * as neighbors. Derived, so no snapshot holds them.
   */
  crossings(ref: TileRef): readonly TileRef[];
  /** The same, but none when all of it is the owner's of `ref`: what to ask
   *  for along a border. Those that are the owner's may still be among them. */
  frontsAcross(ref: TileRef): readonly TileRef[];
  /** `causeways`: the land each open bridge keeps out of the floods. */
  setCrossings(
    links: ReadonlyMap<TileRef, readonly TileRef[]>,
    causeways?: readonly ReadonlySet<TileRef>[],
  ): void;
  /** Whether an open bridge keeps the land at `ref` out of the floods. */
  isCauseway(ref: TileRef): boolean;
  /** Where armies walk over the water: call it again when that changes. */
  setFootWays(ways: FootCrossings, changed: Iterable<TileRef>): void;
  /** Bumped every time a bridge or such a way opens or closes. */
  crossingVersion(): number;
  setShorelineBit(ref: TileRef): void;
  clearShorelineBit(ref: TileRef): void;
  setOcean(ref: TileRef): void;
  setMagnitude(ref: TileRef, value: number): void;
  /** Writes the whole terrain byte (the scenario editor's terrain edits). */
  setTerrainByte(ref: TileRef, value: number): void;
  // State getters and setters (mutable)
  ownerID(ref: TileRef): number;
  hasOwner(ref: TileRef): boolean;

  setOwnerID(ref: TileRef, playerId: number): void;
  hasFallout(ref: TileRef): boolean;
  setFallout(ref: TileRef, value: boolean): void;
  isOnEdgeOfMap(ref: TileRef): boolean;
  isBorder(ref: TileRef): boolean;
  neighbors(ref: TileRef): TileRef[];
  // Zero-allocation neighbor iteration (cardinal only), in the same N, S, W, E
  // order as neighbors(). All cardinal-neighbor helpers share this order so
  // they are interchangeable even in order-sensitive simulation code.
  forEachNeighbor(ref: TileRef, callback: (neighbor: TileRef) => void): void;
  // Writes the cardinal neighbors of ref into out (same N, S, W, E order as
  // neighbors()) and returns the count. out must have length >= 4; reuse it
  // across calls to avoid allocation in hot loops.
  neighbors4(ref: TileRef, out: TileRef[]): number;
  neighbors8(ref: TileRef, out: TileRef[]): number;
  // Zero-allocation neighbor iteration including diagonals, in dx-major
  // order: (-1,-1),(-1,0),(-1,1),(0,-1),(0,1),(1,-1),(1,0),(1,1).
  forEachNeighborWithDiag(
    ref: TileRef,
    callback: (neighbor: TileRef) => void,
  ): void;
  isWater(ref: TileRef): boolean;
  isShore(ref: TileRef): boolean;
  cost(ref: TileRef): number;
  terrainType(ref: TileRef): TerrainType;
  forEachTile(fn: (tile: TileRef) => void): void;

  manhattanDist(c1: TileRef, c2: TileRef): number;
  euclideanDistSquared(c1: TileRef, c2: TileRef): number;
  forEachTileInCircle(
    tile: TileRef,
    radius: number,
    fn: (tile: TileRef, d2: number) => boolean | void,
  ): void;
  circleSearch(
    tile: TileRef,
    radius: number,
    filter?: (tile: TileRef, d2: number) => boolean,
  ): Set<TileRef>;
  bfsSearch(
    tile: TileRef,
    filter: (gm: GameMap, tile: TileRef) => boolean,
    onVisit?: (tile: TileRef) => boolean | void,
  ): boolean;
  bfs(
    tile: TileRef,
    filter: (gm: GameMap, tile: TileRef) => boolean,
  ): ReadonlyTileSet;

  /**
   * Returns the packed per-tile state as an unsigned 16-bit value (`0..65535`).
   *
   * Backed by a `Uint16Array` in `GameMapImpl`, so callers must treat this as `uint16`.
   */
  tileState(tile: TileRef): number;

  /**
   * Applies a packed per-tile state value.
   *
   * `state` must be an unsigned 16-bit value (`0..65535`). Implementations may
   * store this in a `Uint16Array` and will truncate higher bits if provided.
   *
   * Returns `true` when the terrain byte changed (land/water/shoreline/magnitude).
   */
  updateTile(tile: TileRef, state: number): boolean;

  /**
   * Direct access to the per-tile state buffer for zero-copy consumers
   * (e.g. WebGL renderer uploading to a R16UI texture).
   *
   * The returned array is a live reference — it is mutated by `updateTile()`
   * each tick. Callers must not write to it.
   *
   * The bit layout of each `uint16` matches the renderer's tile state:
   *   bits  0-11: ownerID
   *   bit   13:  fallout
   *   bit   14:  defense bonus
   */
  tileStateBuffer(): Uint16Array;

  numTilesWithFallout(): number;
}
