// Connected Component Labeling

import { GameMap, TileRef } from "@sovnation/engine-api/game/GameMap";
import { SnapshotError } from "@sovnation/engine-lib/snapshot/SnapshotType";
import { DebugSpan } from "../../utilities/DebugSpan";

export const LAND_MARKER = 0xff; // Uint8Array sentinel — upgraded to 0xFFFF on Uint16Array promotion
const LAND_MARKER_WIDE = 0xffff;
/** A terrain byte from there on is land: its highest bit is set. */
const LAND_BYTE = 0x80;

function grown(from: Int32Array, length: number): Int32Array<ArrayBuffer> {
  const to = new Int32Array(length);
  to.set(from);
  return to;
}

/** The first run of those joined with `run`. */
function firstOf(joined: Int32Array, run: number): number {
  while (joined[run] !== run) run = joined[run] = joined[joined[run]];
  return run;
}

export interface ConnectedComponentsState {
  componentIds: Uint8Array | Uint16Array;
  componentSizes: (number | undefined)[];
  parents: number[];
  maxId: number;
  landMarker: number;
}

/**
 * Connected component labeling for grid-based maps.
 * Identifies isolated regions, run of tiles by run of tiles.
 */
export class ConnectedComponents {
  private readonly width: number;
  private readonly height: number;
  private readonly numTiles: number;
  private readonly lastRowStart: number;
  private componentIds: Uint8Array | Uint16Array | null = null;
  private _componentSizes: number[] = [];

  // Incremental update state (see addWaterTiles): water tiles are only
  // ever ADDED to the map (land→water via water nukes), so components can
  // only grow or merge — never split.  Merges are tracked with a
  // union-find alias table instead of relabeling tiles.
  private parents: number[] = [];
  private maxId = 0;
  private landMarker: number = LAND_MARKER;

  constructor(
    private readonly map: GameMap,
    private readonly accessTerrainDirectly: boolean = true,
  ) {
    this.width = map.width();
    this.height = map.height();
    this.numTiles = this.width * this.height;
    this.lastRowStart = (this.height - 1) * this.width;
  }

  /** Labels and union-find state, for game snapshots. */
  snapshot(): ConnectedComponentsState | null {
    if (this.componentIds === null) return null;
    const parents = this.parents;
    return {
      componentIds: this.componentIds.slice(),
      componentSizes: [...this._componentSizes],
      // Roots only: find() compresses whatever paths lookups happen to take, which a restore doesn't repeat
      parents: parents.map((_, id) => {
        let root = id;
        while (parents[root] !== root) root = parents[root];
        return root;
      }),
      maxId: this.maxId,
      landMarker: this.landMarker,
    };
  }

  /** Replaces initialize() when restoring a snapshot. */
  restoreSnapshot(s: ConnectedComponentsState): void {
    ConnectedComponents.checkSnapshot(s, this.numTiles);
    this.componentIds = s.componentIds.slice();
    this._componentSizes = s.componentSizes as number[];
    this.parents = [...s.parents];
    this.maxId = s.maxId;
    this.landMarker = s.landMarker;
  }

  /**
   * Snapshots are untrusted: a cycle in parents would hang find(), and a
   * label past maxId would index past it.
   */
  private static checkSnapshot(
    s: ConnectedComponentsState,
    numTiles: number,
  ): void {
    const ids = s.componentIds;
    const wide = ids instanceof Uint16Array;
    // A Uint8Array is promoted before it is given id 253 (see initialize).
    const valid =
      ids.length === numTiles &&
      s.landMarker === (wide ? LAND_MARKER_WIDE : LAND_MARKER) &&
      s.maxId >= 0 &&
      s.maxId <= (wide ? LAND_MARKER_WIDE : 252) &&
      s.parents.length === s.maxId + 1 &&
      // Stored as roots, so every parent is its own parent. 0 is no
      // component: it is never merged into, nor merged.
      s.parents.every(
        (p, id) =>
          p >= 0 &&
          p <= s.maxId &&
          s.parents[p] === p &&
          (p === 0) === (id === 0),
      ) &&
      s.componentSizes.every(
        (n) => n === undefined || (n >= 0 && n <= numTiles),
      ) &&
      ids.every((id) => id <= s.maxId || id === s.landMarker);
    if (!valid) {
      throw new SnapshotError("water components are inconsistent");
    }
  }

  /** Takes over what `other`, labeled on the same waters, worked out. */
  adopt(other: ConnectedComponents): void {
    this.componentIds = other.componentIds;
    this._componentSizes = other._componentSizes;
    this.parents = other.parents;
    this.maxId = other.maxId;
    this.landMarker = other.landMarker;
  }

  /**
   * Labels every water tile: components are numbered from 1 in the order of
   * their first tile, row by row. Row by row too, the water is cut into runs
   * of tiles, each joined to those it touches in the row above.
   */
  initialize(): void {
    DebugSpan.start("ConnectedComponents:initialize");
    const { width, height } = this;
    const bytes = this.terrainBytes();
    // The runs: first tile, tile after the last, and a run before it of the
    // same component (itself: it is the first one).
    let capacity = 4096;
    let begins = new Int32Array(capacity);
    let ends = new Int32Array(capacity);
    let joined = new Int32Array(capacity);
    let runs = 0;
    let above = 0; // the first run of the row above
    for (let y = 0; y < height; y++) {
      const row = runs;
      const rowEnd = (y + 1) * width;
      let tile = y * width;
      let over = above; // the first run above that may reach the next one
      for (;;) {
        while (tile < rowEnd && bytes[tile] >= LAND_BYTE) tile++;
        if (tile === rowEnd) break;
        const begin = tile;
        while (tile < rowEnd && bytes[tile] < LAND_BYTE) tile++;
        if (runs === capacity) {
          capacity *= 2;
          begins = grown(begins, capacity);
          ends = grown(ends, capacity);
          joined = grown(joined, capacity);
        }
        begins[runs] = begin;
        ends[runs] = tile;
        joined[runs] = runs;
        while (over < row && ends[over] + width <= begin) over++;
        for (let k = over; k < row && begins[k] + width < tile; k++) {
          const a = firstOf(joined, k);
          const b = firstOf(joined, runs);
          if (a < b) joined[b] = a;
          else joined[a] = b;
        }
        runs++;
      }
      above = row;
    }

    // Number them. 0xFFFF is reserved as LAND_MARKER_WIDE and must not be
    // assigned to a real component: water beyond keeps no number.
    const idOf = new Uint16Array(runs);
    const sizes: number[] = [];
    let nextId = 0;
    for (let run = 0; run < runs; run++) {
      const start = firstOf(joined, run);
      if (start === run) {
        if (nextId < 0xffff) nextId++;
        if (nextId === 0xffff) continue;
        idOf[run] = nextId;
        sizes[nextId] = 0;
      }
      const id = (idOf[run] = idOf[start]);
      if (id !== 0) sizes[id] += ends[run] - begins[run];
    }

    // One byte a tile, unless a component's number would read as land: 253
    // is where it has always changed.
    const wide = nextId >= 253;
    this.landMarker = wide ? LAND_MARKER_WIDE : LAND_MARKER;
    const ids = wide
      ? new Uint16Array(this.numTiles)
      : new Uint8Array(this.numTiles);
    ids.fill(this.landMarker);
    for (let run = 0; run < runs; run++) {
      ids.fill(idOf[run], begins[run], ends[run]);
    }
    this.componentIds = ids;
    this._componentSizes = sizes;

    // Set up union-find state for incremental updates
    this.maxId = nextId;
    this.parents = new Array(nextId + 1);
    for (let i = 0; i <= nextId; i++) this.parents[i] = i;

    DebugSpan.end();
  }

  /** The terrain itself where it can be read, much faster than a method call
   *  for each tile; else bytes that say which are land. */
  private terrainBytes(): Uint8Array {
    const terrain = (this.map as unknown as { terrain?: Uint8Array }).terrain;
    if (this.accessTerrainDirectly && terrain !== undefined) return terrain;
    return Uint8Array.from({ length: this.numTiles }, (_, tile) =>
      this.map.isWater(tile) ? 0 : LAND_BYTE,
    );
  }

  /**
   * Incrementally add newly converted water tiles (land→water).
   *
   * Because water is only ever added, a new water tile either joins an
   * adjacent component, merges several adjacent components (bridging),
   * or starts a new component (isolated crater).  Merges are recorded in
   * a union-find alias table, so no tiles need relabeling and the cost
   * is O(tiles added) instead of a full-map flood fill.
   *
   * Tiles must already be water in the map. No-op before initialize().
   */
  addWaterTiles(tiles: Iterable<TileRef>): void {
    if (!this.componentIds) return;

    for (const tile of tiles) {
      let ids = this.componentIds;
      if (ids[tile] !== this.landMarker) continue; // already labeled water

      // Collect distinct component roots among cardinal water neighbors
      const x = tile % this.width;
      let r0 = 0;
      let r1 = 0;
      let r2 = 0;
      let r3 = 0;
      if (tile >= this.width) r0 = this.rootAt(tile - this.width);
      if (tile < this.lastRowStart) r1 = this.rootAt(tile + this.width);
      if (x > 0) r2 = this.rootAt(tile - 1);
      if (x < this.width - 1) r3 = this.rootAt(tile + 1);

      // Canonical id: smallest non-zero root (deterministic)
      let canon = 0;
      for (const r of [r0, r1, r2, r3]) {
        if (r !== 0 && (canon === 0 || r < canon)) canon = r;
      }

      if (canon === 0) {
        // Isolated new water: allocate a fresh component id
        const id = this.allocComponentId();
        ids = this.componentIds; // may have been upgraded to Uint16Array
        ids[tile] = id;
        this._componentSizes[id] = 1;
        continue;
      }

      ids[tile] = canon;
      this._componentSizes[canon] = (this._componentSizes[canon] ?? 0) + 1;

      // Union any other adjacent components into the canonical one
      for (const r of [r0, r1, r2, r3]) {
        if (r !== 0 && r !== canon && this.parents[r] !== canon) {
          this.parents[r] = canon;
          this._componentSizes[canon] =
            (this._componentSizes[canon] ?? 0) + (this._componentSizes[r] ?? 0);
          this._componentSizes[r] = 0;
        }
      }
    }
  }

  /** Component root of the water tile at index, or 0 if land/unlabeled. */
  private rootAt(index: number): number {
    const id = this.componentIds![index];
    if (id === 0 || id === this.landMarker) return 0;
    return this.find(id);
  }

  private find(id: number): number {
    const parents = this.parents;
    let root = id;
    while (parents[root] !== root) root = parents[root];
    // Path compression (pure optimization — resolved roots are identical)
    let cur = id;
    while (parents[cur] !== root) {
      const next = parents[cur];
      parents[cur] = root;
      cur = next;
    }
    return root;
  }

  private allocComponentId(): number {
    // Saturate at the last usable id (0xFFFF is the land marker after
    // Uint16Array promotion).  Unreachable in practice.
    if (this.maxId >= 0xfffe) return this.maxId;
    const id = ++this.maxId;
    if (id >= 253 && this.componentIds instanceof Uint8Array) {
      this.componentIds = this.upgradeToUint16Array(this.componentIds);
      this.landMarker = LAND_MARKER_WIDE;
    }
    this.parents[id] = id;
    return id;
  }

  /**
   * Upgrade from Uint8Array to Uint16Array when we exceed 254 components.
   * Remaps 0xFF land markers to 0xFFFF so component id 255 is unambiguous.
   */
  private upgradeToUint16Array(ids: Uint8Array): Uint16Array {
    const newIds = new Uint16Array(this.numTiles);
    for (let i = 0; i < this.numTiles; i++) {
      newIds[i] = ids[i] === LAND_MARKER ? LAND_MARKER_WIDE : ids[i];
    }
    return newIds;
  }

  getComponentId(tile: TileRef): number {
    if (!this.componentIds) return 0;
    const id = this.componentIds[tile] ?? 0;
    if (id === 0 || id === this.landMarker) return id;
    return this.find(id);
  }

  /** Returns the number of water tiles in the given component, or 0 if unknown. */
  getComponentSize(componentId: number): number {
    if (componentId <= 0 || componentId > this.maxId) return 0;
    return this._componentSizes[this.find(componentId)] ?? 0;
  }
}
