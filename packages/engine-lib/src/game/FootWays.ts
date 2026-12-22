import type { GameMap, TileRef } from "@sovnation/engine-api/game/GameMap";
import { BRIDGE_SPAN } from "./BridgeRules";
import { shoresOf } from "./Continents";
import { climateCell, climateOf, NO_FROST } from "./Seasons";

// SovNation: where armies walk over water. A river or a narrow sea that is
// frozen, or that a drought emptied, joins its two banks as a military bridge
// does, for as long as it lasts: attacks go over, both ways.

/** Widest water an army walks over (tiles): what a bridge spans. */
export const FOOT_SPAN = BRIDGE_SPAN;

/** More than there may be ways: two numbers in one, to sort them by both. */
const ITEMS = 0x100000;

/** Numbers sorted by a key: from a tile or a cell to the ways it is part of. */
class Index {
  private readonly keys: Uint32Array;
  private readonly from: Uint32Array;
  readonly items: Uint32Array;

  /** @param pairs - key * ITEMS + item, in any order. */
  constructor(pairs: Float64Array) {
    pairs.sort();
    const keys: number[] = [];
    const from: number[] = [];
    const items: number[] = [];
    let last = -1;
    for (let i = 0; i < pairs.length; i++) {
      if (i > 0 && pairs[i] === pairs[i - 1]) continue;
      const item = pairs[i] % ITEMS;
      const key = (pairs[i] - item) / ITEMS;
      if (key !== last) {
        keys.push(key);
        from.push(items.length);
        last = key;
      }
      items.push(item);
    }
    from.push(items.length);
    this.keys = Uint32Array.from(keys);
    this.from = Uint32Array.from(from);
    this.items = Uint32Array.from(items);
  }

  /** Calls back with the items of `key`, in order. */
  forEach(key: number, visit: (item: number) => void): void {
    let lo = 0;
    let hi = this.keys.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.keys[mid] < key) lo = mid + 1;
      else hi = mid;
    }
    if (this.keys[lo] !== key) return;
    for (let i = this.from[lo]; i < this.from[lo + 1]; i++) {
      visit(this.items[i]);
    }
  }
}

/** GameMapImpl.IS_LAND_BIT. */
const LAND = 1 << 7;

const NOWHERE: readonly TileRef[] = [];

/**
 * All the ways over the water of a map, straight along a row or a column,
 * and those open now. `holds` says whether an army may stand on the water at
 * a tile.
 */
export class FootWays {
  /** The two banks of each way. */
  private readonly near: Uint32Array;
  private readonly far: Uint32Array;
  private readonly isOpen: Uint8Array;
  private readonly byTile: Index;
  /** By tile of the half-size map: the ways over its water. */
  private readonly byCell: Index;
  /** One bit per tile of the half-size map: whether any goes over it. */
  private readonly under: Uint8Array;
  /** The other banks, from each bank of an open way. */
  private readonly across_ = new Map<TileRef, readonly TileRef[]>();
  /** One bit per tile: whether it is one of these banks. */
  private readonly isBank: Uint8Array;
  private readonly halfWidth: number;

  constructor(
    private readonly map: GameMap,
    private readonly holds: (tile: TileRef) => boolean,
  ) {
    const w = map.width();
    this.halfWidth = w >> 1;
    const ways = this.survey();
    this.near = Uint32Array.from(ways, ([near]) => near);
    this.far = Uint32Array.from(ways, ([, far]) => far);
    this.isOpen = new Uint8Array(ways.length);
    this.isBank = new Uint8Array(((w * map.height()) >> 3) + 1);
    const banks = new Float64Array(ways.length * 2);
    for (let i = 0; i < ways.length; i++) {
      banks[2 * i] = this.near[i] * ITEMS + i;
      banks[2 * i + 1] = this.far[i] * ITEMS + i;
    }
    this.byTile = new Index(banks);
    const cells: number[] = [];
    this.under = new Uint8Array(((w * map.height()) >> 5) + 1);
    for (let i = 0; i < ways.length; i++) {
      this.eachTile(i, (tile) => {
        const cell = this.cellOf(tile);
        cells.push(cell * ITEMS + i);
        this.under[cell >>> 3] |= 1 << (cell & 7);
      });
    }
    this.byCell = new Index(Float64Array.from(cells));
  }

  /** How many there are, open or not: each has a number below. */
  get size(): number {
    return this.near.length;
  }

  /** The land an army walks to from the bank `tile`, over the water. */
  across(tile: TileRef): readonly TileRef[] {
    // Asked for every border tile, all the time.
    return (this.isBank[tile >>> 3] & (1 << (tile & 7))) === 0
      ? NOWHERE
      : this.across_.get(tile)!;
  }

  open(way: number): boolean {
    return this.isOpen[way] !== 0;
  }

  banks(way: number): readonly [near: TileRef, far: TileRef] {
    return [this.near[way], this.far[way]];
  }

  /** Its water, from one bank to the other. */
  eachTile(way: number, visit: (tile: TileRef) => void): void {
    const near = this.near[way];
    const far = this.far[way];
    const step = far - near <= FOOT_SPAN + 1 ? 1 : this.map.width();
    for (let t = near + step; t < far; t += step) visit(t);
  }

  /**
   * Looks again at the ways over these tiles of the half-size map (null: at
   * all of them). Returns those that opened or closed, in order.
   */
  update(cells: Iterable<TileRef> | null): number[] {
    const changed: number[] = [];
    if (cells === null) {
      for (let way = 0; way < this.size; way++) this.look(way, changed);
    } else {
      const ways = new Set<number>();
      for (const cell of cells) {
        if ((this.under[cell >>> 3] & (1 << (cell & 7))) === 0) continue;
        this.byCell.forEach(cell, (way) => ways.add(way));
      }
      for (const way of [...ways].sort((a, b) => a - b)) {
        this.look(way, changed);
      }
    }
    for (const way of changed) {
      this.join(this.near[way]);
      this.join(this.far[way]);
    }
    return changed;
  }

  private look(way: number, changed: number[]): void {
    const open = this.walkable(way) ? 1 : 0;
    if (this.isOpen[way] === open) return;
    this.isOpen[way] = open;
    changed.push(way);
  }

  private walkable(way: number): boolean {
    const near = this.near[way];
    const far = this.far[way];
    // A bank blown into the water.
    if (!this.map.isLand(near) || !this.map.isLand(far)) return false;
    const step = far - near <= FOOT_SPAN + 1 ? 1 : this.map.width();
    for (let t = near + step; t < far; t += step) {
      if (!this.holds(t)) return false;
    }
    return true;
  }

  private join(bank: TileRef): void {
    const others: TileRef[] = [];
    this.byTile.forEach(bank, (way) => {
      if (this.isOpen[way] === 0) return;
      const near = this.near[way];
      others.push(near === bank ? this.far[way] : near);
    });
    if (others.length > 0) {
      this.across_.set(bank, others);
      this.isBank[bank >>> 3] |= 1 << (bank & 7);
    } else {
      this.across_.delete(bank);
      this.isBank[bank >>> 3] &= ~(1 << (bank & 7));
    }
  }

  private cellOf(tile: TileRef): TileRef {
    const w = this.map.width();
    const x = tile % w;
    return (((tile - x) / w) >> 1) * this.halfWidth + (x >> 1);
  }

  /** Every way there may ever be, in reading order. */
  private survey(): [near: TileRef, far: TileRef][] {
    const w = this.map.width();
    const h = this.map.height();
    // Direct terrain access, same precedent as ConnectedComponents: the whole
    // map is read here, on every screen, as the game loads.
    const { terrain } = this.map as unknown as { terrain: Uint8Array };
    const ways: [TileRef, TileRef][] = [];
    /** The last land met in each column. */
    const above = new Int32Array(w).fill(-1);
    for (let y = 0; y < h; y++) {
      const row = y * w;
      let left = -1;
      for (let x = 0; x < w; x++) {
        const t = row + x;
        if ((terrain[t] & LAND) === 0) continue;
        if (left >= 0 && t - left > 1) this.propose(ways, left, t, 1);
        if (above[x] >= 0 && t - above[x] > w) {
          this.propose(ways, above[x], t, w);
        }
        left = t;
        above[x] = t;
      }
    }
    return ways;
  }

  private propose(
    ways: [TileRef, TileRef][],
    near: TileRef,
    far: TileRef,
    step: number,
  ): void {
    const gap = (far - near) / step - 1;
    if (gap < 1 || gap > FOOT_SPAN) return;
    const { map } = this;
    if (map.isImpassable(near) || map.isImpassable(far)) return;
    // From one continent to another it takes a carrier (Continents.ts).
    if ((shoresOf(map, near) & shoresOf(map, far)) === 0) return;
    const climate = climateOf(map);
    let freezes = true;
    let river = true;
    for (let t = near + step; t < far; t += step) {
      freezes &&= climate.frost[climateCell(climate, map, t)] !== NO_FROST;
      river &&= !map.isOcean(t);
    }
    if (freezes || river) ways.push([near, far]);
  }
}
