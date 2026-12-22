import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import type { GameMapImpl } from "@sovnation/engine-lib/game/GameMapImpl";
import {
  type ByHalf,
  type Climate,
  climateOf,
} from "@sovnation/engine-lib/game/Seasons";

const LAND = 0x80;
/** What closed water reads as: impassable land. */
const CLOSED = 0x9f;

/** Why a cell is closed. */
const ICE = 1;
/** Frozen by a cold wave, or dried up (`closeCells`). */
const OTHER = 2;

/** No frost is that low: nothing is frozen. */
const NO_ICE: ByHalf = [-1, -1];

/**
 * SovNation: the seas as ships may sail them today. The Earth's own terrain
 * never changes when water freezes: people still see a sea there, coasts stay
 * coasts, and it thaws in spring. Only this chart does. It is a copy of the
 * terrain of both maps (the full one, and the half-size one that routes are
 * searched on) where water under ice reads as impassable land, so everything
 * that looks for a way by water simply finds none there.
 *
 * Ice comes and goes by whole tiles of the half-size map, the cells of the
 * climate (Seasons.ts): both maps always agree.
 */
export class SeaChart {
  /** The full map and the half-size one, as ships know them. Read only. */
  readonly map: GameMapImpl;
  readonly mini: GameMapImpl;

  private readonly climate: Climate;
  private readonly mapTerrain: Uint8Array;
  private readonly miniTerrain: Uint8Array;
  private readonly mapBytes: Uint8Array;
  private readonly miniBytes: Uint8Array;
  /** Of each tile of the half-size map: ICE, OTHER, both or none. */
  private readonly closed: Uint8Array;
  private levels: ByHalf = NO_ICE;
  private others: ReadonlySet<TileRef> = new Set();

  constructor(full: GameMapImpl, half: GameMapImpl) {
    this.climate = climateOf(full);
    this.mapTerrain = terrainOf(full);
    this.miniTerrain = terrainOf(half);
    // Not slice(): of a Node buffer, that is the same bytes.
    this.mapBytes = new Uint8Array(this.mapTerrain);
    this.miniBytes = new Uint8Array(this.miniTerrain);
    this.closed = new Uint8Array(this.miniBytes.length);
    this.map = full.withTerrain(this.mapBytes);
    this.mini = half.withTerrain(this.miniBytes);
  }

  /** How far the ice reaches (Season.ice), [-1, -1] when none was laid yet. */
  iceLevels(): ByHalf {
    return this.levels;
  }

  /** Cells closed by something else than the time of the year. */
  closedCells(): ReadonlySet<TileRef> {
    return this.others;
  }

  /** Whether the water at `tile` is closed to ships. */
  isClosed(tile: TileRef): boolean {
    return (
      (this.mapBytes[tile] & LAND) !== 0 && (this.mapTerrain[tile] & LAND) === 0
    );
  }

  /** Whether nothing of that tile of the half-size map can be sailed. */
  isClosedCell(cell: TileRef): boolean {
    return this.closed[cell] !== 0;
  }

  /**
   * Lets the ice reach the frost of `levels`, and closes `others` besides.
   * Returns the tiles of the half-size map where ships may now go and could
   * not, or the reverse; none when all is as before.
   */
  update(levels: ByHalf, others: ReadonlySet<TileRef>): Set<TileRef> {
    const changed = new Set<TileRef>();
    this.freeze(levels, changed);
    if (others !== this.others) {
      for (const cell of this.others) {
        if (!others.has(cell)) this.set(cell, OTHER, false, changed);
      }
      for (const cell of others) this.set(cell, OTHER, true, changed);
      this.others = others;
    }
    if (changed.size > 0) {
      this.map.touchWater();
      this.mini.touchWater();
    }
    return changed;
  }

  private freeze(levels: ByHalf, changed: Set<TileRef>): void {
    const { frost, width, equator } = this.climate;
    const w = this.mini.width();
    const h = this.mini.height();
    const across = Math.min(w, width);
    const down = Math.min(h, this.climate.height);
    const { closed, levels: before } = this;
    for (const half of [0, 1] as const) {
      const now = levels[half];
      const was = before[half];
      if (now === was) continue;
      const lo = Math.min(now, was);
      const hi = Math.max(now, was);
      const freezes = now > was;
      const y1 = half === 0 ? Math.min(equator, down) : down;
      for (let y = half === 0 ? 0 : equator; y < y1; y++) {
        const row = y * width;
        const cells = y * w;
        for (let x = 0; x < across; x++) {
          const f = frost[row + x];
          if (f <= lo || f > hi) continue;
          const cell = cells + x;
          if (((closed[cell] & ICE) !== 0) !== freezes) {
            this.set(cell, ICE, freezes, changed);
          }
        }
      }
    }
    this.levels = levels;
  }

  private set(
    cell: TileRef,
    why: number,
    shut: boolean,
    changed: Set<TileRef>,
  ): void {
    const was = this.closed[cell];
    const now = shut ? was | why : was & ~why;
    this.closed[cell] = now;
    if ((was !== 0) === (now !== 0)) return;
    if (this.write(cell)) changed.add(cell);
  }

  /** Copies the terrain of a cell, closed or not. Whether there was water. */
  private write(cell: TileRef): boolean {
    const shut = this.closed[cell] !== 0;
    const b = this.miniTerrain[cell];
    let water = (b & LAND) === 0;
    this.miniBytes[cell] = shut && water ? CLOSED : b;
    const w = this.map.width();
    const mw = this.mini.width();
    const cx = cell % mw;
    const x = cx * 2;
    const y = ((cell - cx) / mw) * 2;
    const maxX = Math.min(w - 1, x + 1);
    const maxY = Math.min(this.map.height() - 1, y + 1);
    for (let ty = y; ty <= maxY; ty++) {
      for (let tx = x; tx <= maxX; tx++) {
        const tile = ty * w + tx;
        const byte = this.mapTerrain[tile];
        const wet = (byte & LAND) === 0;
        this.mapBytes[tile] = shut && wet ? CLOSED : byte;
        water ||= wet;
      }
    }
    return water;
  }

  /**
   * The terrain itself changed (water nukes): copies it again. `tiles` are
   * those of the full map; the half-size map, a quarter of its size, is
   * copied whole.
   */
  refresh(tiles: Iterable<TileRef>): void {
    const { closed, mapBytes, mapTerrain, miniBytes, miniTerrain } = this;
    const w = this.map.width();
    const mw = this.mini.width();
    const mh = this.mini.height();
    for (const tile of tiles) {
      const byte = mapTerrain[tile];
      const x = tile % w;
      const cx = x >> 1;
      const cy = ((tile - x) / w) >> 1;
      const shut =
        (byte & LAND) === 0 && cx < mw && cy < mh && closed[cy * mw + cx] !== 0;
      mapBytes[tile] = shut ? CLOSED : byte;
    }
    miniBytes.set(miniTerrain);
    for (let cell = 0; cell < closed.length; cell++) {
      if (closed[cell] !== 0 && (miniTerrain[cell] & LAND) === 0) {
        miniBytes[cell] = CLOSED;
      }
    }
    this.map.touchWater();
    this.mini.touchWater();
  }

  /** The same after a change of the whole map (the scenario editor). */
  refreshAll(): void {
    this.mapBytes.set(this.mapTerrain);
    this.miniBytes.set(this.miniTerrain);
    for (let cell = 0; cell < this.closed.length; cell++) {
      if (this.closed[cell] !== 0) this.write(cell);
    }
    this.map.touchWater();
    this.mini.touchWater();
  }
}

function terrainOf(map: GameMapImpl): Uint8Array {
  // Direct terrain access, same precedent as ConnectedComponents
  return (map as unknown as { terrain: Uint8Array }).terrain;
}
