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

/** Why a cell is closed: the ice of the winter... */
const ICE = 1;
/** ...that of a cold wave... */
const COLD = 2;
/** ...or no water left in it. */
const DRY = 4;
/** Its ice was broken, and ships go through until it has thawed. */
const BROKEN = 8;
/** An island is drawn there (DrawnIsles.ts): closed for good. */
const ISLE = 16;

function isShut(bits: number): boolean {
  return (
    (bits & (DRY | ISLE)) !== 0 ||
    ((bits & (ICE | COLD)) !== 0 && (bits & BROKEN) === 0)
  );
}

/** Water closed besides the ice of the winter, in tiles of the half-size map. */
export interface ClosedWater {
  /** Frozen by a cold wave. */
  cold: ReadonlySet<TileRef>;
  /** Dried up. */
  dry: ReadonlySet<TileRef>;
}

export const NOTHING_CLOSED: ClosedWater = { cold: new Set(), dry: new Set() };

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
 *
 * Bombs, carriers and warships break the ice (crack). Where they do, ships
 * go through for as long as it lasts: it only freezes again next winter.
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
  /** Of each tile of the half-size map: ICE, COLD, DRY, BROKEN, ISLE. */
  private readonly closed: Uint8Array;
  private levels: ByHalf = NO_ICE;
  private others: ClosedWater = NOTHING_CLOSED;
  /** Cells whose ice is broken, those not opened to ships yet included. */
  private readonly broken = new Set<TileRef>();
  /** Broken since the last openCracks(). */
  private readonly cracks = new Set<TileRef>();
  private shutVersion = 0;

  /** @param isles - tiles of the half-size map that are closed for good. */
  constructor(
    full: GameMapImpl,
    half: GameMapImpl,
    isles: readonly TileRef[] = [],
  ) {
    this.climate = climateOf(full);
    this.mapTerrain = terrainOf(full);
    this.miniTerrain = terrainOf(half);
    // Not slice(): of a Node buffer, that is the same bytes.
    this.mapBytes = new Uint8Array(this.mapTerrain);
    this.miniBytes = new Uint8Array(this.miniTerrain);
    this.closed = new Uint8Array(this.miniBytes.length);
    this.map = full.withTerrain(this.mapBytes);
    this.mini = half.withTerrain(this.miniBytes);
    for (const cell of isles) {
      this.closed[cell] = ISLE;
      this.write(cell);
    }
  }

  /** Changes with what ships find: see ahead(). */
  version(): number {
    return this.shutVersion;
  }

  /** How far the ice reaches (Season.ice), [-1, -1] when none was laid yet. */
  iceLevels(): ByHalf {
    return this.levels;
  }

  /** What is closed besides the ice of the winter. */
  closedWater(): ClosedWater {
    return this.others;
  }

  /** Cells whose ice is broken. */
  brokenCells(): ReadonlySet<TileRef> {
    return this.broken;
  }

  /** Those of them that ships can't go through yet: see openCracks(). */
  freshCracks(): ReadonlySet<TileRef> {
    return this.cracks;
  }

  private cellOf(tile: TileRef): TileRef {
    const w = this.map.width();
    const x = tile % w;
    return (((tile - x) / w) >> 1) * this.mini.width() + (x >> 1);
  }

  /** Whether there is unbroken ice on the water at `tile`. */
  isSolidIce(tile: TileRef): boolean {
    if ((this.mapTerrain[tile] & LAND) !== 0) return false;
    const cell = this.cellOf(tile);
    return (this.closed[cell] & (ICE | COLD)) !== 0 && !this.broken.has(cell);
  }

  /** Whether an army may walk there: on unbroken ice, or on a dry bed. */
  bearsArmy(tile: TileRef): boolean {
    if ((this.mapTerrain[tile] & LAND) !== 0) return false;
    const cell = this.cellOf(tile);
    const bits = this.closed[cell];
    if ((bits & DRY) !== 0) return true;
    return (bits & (ICE | COLD)) !== 0 && !this.broken.has(cell);
  }

  /** Whether the water at `tile` dried up: no ship gets through, whatever it
   *  breaks. */
  isDryBed(tile: TileRef): boolean {
    return (
      (this.mapTerrain[tile] & LAND) === 0 && this.isDryCell(this.cellOf(tile))
    );
  }

  /** The same for a tile of the half-size map. */
  isDryCell(cell: TileRef): boolean {
    return (this.closed[cell] & DRY) !== 0;
  }

  /** Whether an island is drawn on the water at `tile`. */
  isIsle(tile: TileRef): boolean {
    return (this.closed[this.cellOf(tile)] & ISLE) !== 0;
  }

  /** Whether the ice on the water at `tile` is broken. */
  isBrokenIce(tile: TileRef): boolean {
    return (
      this.broken.size > 0 &&
      (this.mapTerrain[tile] & LAND) === 0 &&
      this.broken.has(this.cellOf(tile))
    );
  }

  /** Whether the water at `tile` is closed to ships. */
  isClosed(tile: TileRef): boolean {
    return (
      (this.mapBytes[tile] & LAND) !== 0 && (this.mapTerrain[tile] & LAND) === 0
    );
  }

  /** Whether nothing of that tile of the half-size map can be sailed. */
  isClosedCell(cell: TileRef): boolean {
    return isShut(this.closed[cell]);
  }

  /**
   * Breaks the ice within `radius` tiles of `tile`: at least that of its own
   * cell. Returns the cells it broke. Ships go through from the next
   * openCracks() on.
   */
  crack(tile: TileRef, radius: number): TileRef[] {
    const w = this.map.width();
    const mw = this.mini.width();
    const mh = this.mini.height();
    const x = tile % w;
    const y = (tile - x) / w;
    const own = this.cellOf(tile);
    const out: TileRef[] = [];
    const cx0 = Math.max(0, (x - radius) >> 1);
    const cx1 = Math.min(mw - 1, (x + radius) >> 1);
    const cy1 = Math.min(mh - 1, (y + radius) >> 1);
    for (let cy = Math.max(0, (y - radius) >> 1); cy <= cy1; cy++) {
      for (let cx = cx0; cx <= cx1; cx++) {
        const cell = cy * mw + cx;
        if ((this.closed[cell] & (ICE | COLD)) === 0) continue;
        // From the middle of the cell.
        const dx = cx * 2 + 0.5 - x;
        const dy = cy * 2 + 0.5 - y;
        if (dx * dx + dy * dy > radius * radius && cell !== own) continue;
        if (this.broken.has(cell) || !this.hasWater(cell)) continue;
        this.broken.add(cell);
        this.cracks.add(cell);
        out.push(cell);
      }
    }
    return out;
  }

  /** Lets ships through the ice broken since the last time: where they may
   *  now go and could not, as update() returns it. */
  openCracks(): Set<TileRef> {
    const changed = new Set<TileRef>();
    for (const cell of this.cracks) this.set(cell, BROKEN, true, changed);
    this.cracks.clear();
    this.touch(changed);
    return changed;
  }

  /** Breaks these cells again, in a game resumed. */
  restoreCracks(broken: Iterable<TileRef>, fresh: Iterable<TileRef>): void {
    for (const cell of broken) {
      this.broken.add(cell);
      this.cracks.add(cell);
    }
    for (const cell of fresh) this.cracks.delete(cell);
    this.openCracks();
    for (const cell of fresh) this.cracks.add(cell);
  }

  /**
   * Lays the ice of the day the game begins, or goes on, on a chart just made:
   * what update() does later, all of it at once. Returns the tiles of the
   * half-size map where ships may not go.
   */
  lay(levels: ByHalf): TileRef[] {
    const { equator } = this.climate;
    const down = Math.min(this.mini.height(), this.climate.height);
    const laid: TileRef[] = [];
    for (let y = 0; y < down; y++) {
      this.layRow(y, levels[y < equator ? 0 : 1], laid);
    }
    this.levels = [levels[0], levels[1]];
    this.shutVersion++;
    this.map.touchWater();
    this.mini.touchWater();
    return laid;
  }

  private layRow(y: number, level: number, laid: TileRef[]): void {
    if (level < 0) return;
    const { frost, width } = this.climate;
    const { closed } = this;
    const across = Math.min(this.mini.width(), width);
    const row = y * this.mini.width();
    for (let x = 0; x < across; x++) {
      if (frost[y * width + x] > level) continue;
      closed[row + x] |= ICE;
      if (this.write(row + x)) laid.push(row + x);
    }
  }

  /**
   * Lets the ice reach the frost of `levels`, and closes `others` besides.
   * Returns the tiles of the half-size map where ships may now go and could
   * not, or the reverse; none when all is as before.
   */
  update(levels: ByHalf, others: ClosedWater): Set<TileRef> {
    const changed = new Set<TileRef>();
    this.eachChange(levels, others, (cell, bit, on) =>
      this.set(cell, bit, on, changed),
    );
    this.levels = [levels[0], levels[1]];
    this.others = others;
    // Where it has thawed, it freezes again whole next time.
    for (const cell of this.broken) {
      if ((this.closed[cell] & (ICE | COLD)) !== 0) continue;
      this.broken.delete(cell);
      this.cracks.delete(cell);
      this.set(cell, BROKEN, false, changed);
    }
    this.touch(changed);
    return changed;
  }

  /**
   * The half-size map as update() would leave it, and where ships would find
   * it changed. Nothing moves yet: it is for whoever works out the routes of
   * that day ahead of it.
   */
  ahead(
    levels: ByHalf,
    others: ClosedWater,
  ): { mini: GameMapImpl; changed: Set<TileRef> } {
    const bytes = new Uint8Array(this.miniBytes);
    const changed = new Set<TileRef>();
    const settle = (cell: TileRef, bits: number) => {
      // Where it has thawed, nothing is broken any more: it is open anyway.
      const shut = isShut(bits);
      if (shut === isShut(this.closed[cell]) || !this.hasWater(cell)) return;
      changed.add(cell);
      const byte = this.miniTerrain[cell];
      bytes[cell] = shut && (byte & LAND) === 0 ? CLOSED : byte;
    };
    const turn = (was: number, bit: number, on: boolean) =>
      on ? was | bit : was & ~bit;
    if (others === this.others) {
      // Only the winter moves: each cell changes once.
      this.eachFrozen(levels, (cell, bit, on) =>
        settle(cell, turn(this.closed[cell], bit, on)),
      );
    } else {
      const next = new Map<TileRef, number>();
      this.eachChange(levels, others, (cell, bit, on) =>
        next.set(cell, turn(next.get(cell) ?? this.closed[cell], bit, on)),
      );
      for (const [cell, bits] of next) settle(cell, bits);
    }
    return { mini: this.mini.withTerrain(bytes), changed };
  }

  /** What closes and what opens, cell by cell, for the ice to reach `levels`
   *  and `others` to be closed besides. */
  private eachChange(
    levels: ByHalf,
    others: ClosedWater,
    visit: (cell: TileRef, bit: number, on: boolean) => void,
  ): void {
    this.eachFrozen(levels, visit);
    const swap = (
      bit: number,
      before: ReadonlySet<TileRef>,
      now: ReadonlySet<TileRef>,
    ) => {
      if (now === before) return;
      for (const cell of before) if (!now.has(cell)) visit(cell, bit, false);
      for (const cell of now) if (!before.has(cell)) visit(cell, bit, true);
    };
    swap(COLD, this.others.cold, others.cold);
    swap(DRY, this.others.dry, others.dry);
  }

  private touch(changed: ReadonlySet<TileRef>): void {
    if (changed.size === 0) return;
    this.shutVersion++;
    const w = this.mini.width();
    const where: TileRef[] = [];
    for (const cell of changed) {
      const cx = cell % w;
      where.push(((cell - cx) / w) * 2 * this.map.width() + cx * 2);
    }
    this.map.touchWater(where);
    this.mini.touchWater();
  }

  private eachFrozen(
    levels: ByHalf,
    visit: (cell: TileRef, bit: number, on: boolean) => void,
  ): void {
    const { closed, levels: before } = this;
    for (const half of [0, 1] as const) {
      const freezes = levels[half] > before[half];
      for (const cell of this.between(half, before[half], levels[half])) {
        if (((closed[cell] & ICE) !== 0) !== freezes) visit(cell, ICE, freezes);
      }
    }
  }

  /** The last answers of between(), by half. */
  private readonly bands: { lo: number; hi: number; cells: Uint32Array }[] = [];

  /**
   * The cells of that half of the Earth whose frost lies between two levels:
   * those that freeze or thaw from one to the other. Asked twice in a row, by
   * ahead() and by update() on the day.
   */
  private between(half: 0 | 1, was: number, now: number): Uint32Array {
    const lo = Math.min(now, was);
    const hi = Math.max(now, was);
    const known = this.bands[half];
    if (known !== undefined && known.lo === lo && known.hi === hi) {
      return known.cells;
    }
    const cells: TileRef[] = [];
    if (lo < hi) {
      const { frost, width, height, equator } = this.climate;
      const w = this.mini.width();
      const across = Math.min(w, width);
      const down = Math.min(this.mini.height(), height);
      const y1 = half === 0 ? Math.min(equator, down) : down;
      for (let y = half === 0 ? 0 : equator; y < y1; y++) {
        const row = y * width;
        for (let x = 0; x < across; x++) {
          const f = frost[row + x];
          if (f > lo && f <= hi) cells.push(y * w + x);
        }
      }
    }
    const band = { lo, hi, cells: Uint32Array.from(cells) };
    this.bands[half] = band;
    return band.cells;
  }

  private set(
    cell: TileRef,
    bit: number,
    on: boolean,
    changed: Set<TileRef>,
  ): void {
    const was = this.closed[cell];
    const now = on ? was | bit : was & ~bit;
    this.closed[cell] = now;
    if (now !== was) this.shutVersion++;
    if (isShut(was) === isShut(now)) return;
    if (!this.write(cell)) return;
    // Closed and opened again in one go, it is as before.
    if (!changed.delete(cell)) changed.add(cell);
  }

  private hasWater(cell: TileRef): boolean {
    if ((this.miniTerrain[cell] & LAND) === 0) return true;
    const w = this.map.width();
    const cx = cell % this.mini.width();
    const cy = (cell - cx) / this.mini.width();
    const maxX = Math.min(w - 1, cx * 2 + 1);
    const maxY = Math.min(this.map.height() - 1, cy * 2 + 1);
    for (let y = cy * 2; y <= maxY; y++) {
      for (let x = cx * 2; x <= maxX; x++) {
        if ((this.mapTerrain[y * w + x] & LAND) === 0) return true;
      }
    }
    return false;
  }

  /** Copies the terrain of a cell, closed or not. Whether there was water. */
  private write(cell: TileRef): boolean {
    const shut = isShut(this.closed[cell]);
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
        (byte & LAND) === 0 &&
        cx < mw &&
        cy < mh &&
        isShut(closed[cy * mw + cx]);
      mapBytes[tile] = shut ? CLOSED : byte;
    }
    miniBytes.set(miniTerrain);
    for (let cell = 0; cell < closed.length; cell++) {
      if (isShut(closed[cell]) && (miniTerrain[cell] & LAND) === 0) {
        miniBytes[cell] = CLOSED;
      }
    }
    this.shutVersion++;
    this.map.touchWater();
    this.mini.touchWater();
  }

  /** The same after a change of the whole map (the scenario editor). */
  refreshAll(): void {
    this.mapBytes.set(this.mapTerrain);
    this.miniBytes.set(this.miniTerrain);
    for (let cell = 0; cell < this.closed.length; cell++) {
      if (isShut(this.closed[cell])) this.write(cell);
    }
    this.shutVersion++;
    this.map.touchWater();
    this.mini.touchWater();
  }
}

function terrainOf(map: GameMapImpl): Uint8Array {
  // Direct terrain access, same precedent as ConnectedComponents
  return (map as unknown as { terrain: Uint8Array }).terrain;
}
