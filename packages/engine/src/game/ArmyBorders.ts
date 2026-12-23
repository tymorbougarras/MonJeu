import type { GameMap, TileRef } from "@sovnation/engine-api/game/GameMap";
import { CELL, CELL_BITS, type CellMap } from "./ArmyCells";
import type { Game, Player } from "./Game";

/** The arrays of GameMapImpl, and what their bits say. */
interface MapArrays {
  readonly terrain: Uint8Array;
  readonly state: Uint16Array;
  watchCrossings(fn: (bank: TileRef) => void): void;
}
const LAND_BIT = 0x80;
/** Land of the greatest magnitude. */
const IMPASSABLE_BITS = 0x9f;
const OWNER_BITS = 0xfff;

/**
 * A river or a strait this narrow (water tiles, straight across) is a border
 * too when the other bank is not ours: the army lines it, lightly.
 */
export const BANK_REACH = 4;

/** The army is back in force on a border at peace this long before the end. */
const PEACE_WATCH_TICKS = 300;

/** What a border cell faces (bits: often several at once). */
const Facing = { Enemy: 1, Wild: 2, Ally: 4, Coast: 8, Bank: 16 } as const;
type Side = typeof Facing.Enemy | typeof Facing.Wild | typeof Facing.Ally;

/** Cells of a player's land on its edge, by what they face, in order. */
export interface BorderCells {
  /** A country. */
  readonly enemy: readonly number[];
  /** Land of no one, or of a country at peace with the player. */
  readonly wild: readonly number[];
  readonly ally: readonly number[];
  /** The water. */
  readonly coast: readonly number[];
  /**
   * Of a river or a strait whose other side, at most BANK_REACH tiles away,
   * is neither the player's own nor an ally's.
   */
  readonly bank: readonly number[];
}

/** What was found of a player's border, and when. */
interface Known {
  /** ArmyBorders.changes at the time. */
  since: number;
  terrain: number;
  /** The countries met, and what their borders were to the player. */
  sides: Map<number, Side>;
  /** The border cells in order, and what each faces. */
  cells: number[];
  facing: number[];
  sorted: BorderCells;
}

/**
 * SovNation: what every army's border faces, cell by cell.
 *
 * The guards ask it all the time, of borders thousands of tiles long where
 * seldom one cell in ten has changed since: only those are read again.
 */
export class ArmyBorders {
  private readonly map: GameMap;
  private readonly terrain: Uint8Array;
  private readonly state: Uint16Array;
  private readonly width: number;
  /**
   * By cell (one row further, so that the first has one above it): the value
   * of `changes` when a tile last changed hands there or in a cell beside it,
   * or a crossing opened or closed there.
   */
  private readonly stirred: Uint32Array;
  private changes = 1;
  /** The last of them written there, whatever the cell. */
  private lastStirred = 0;
  private readonly known = new Map<number, Known>();
  /** All zeros between two calls. */
  private readonly scratch: Uint8Array;
  // Whose border is being read.
  private me = 0;
  private player: Player | null = null;
  private sides = new Map<number, Side>();

  /** @param cw @param ch how many cells wide and high the map is */
  constructor(
    private readonly mg: Game,
    private readonly cw: number,
    ch: number,
  ) {
    this.map = mg.map();
    // Direct access to the terrain and the owners, same precedent as
    // ConnectedComponents: every tile of every border is looked at here, with
    // its neighbours, and this was the dearest thing an army asked.
    const arrays = this.map as unknown as MapArrays;
    this.terrain = arrays.terrain;
    this.state = arrays.state;
    this.width = this.map.width();
    this.stirred = new Uint32Array(cw * (ch + 2));
    this.scratch = new Uint8Array(cw * ch);
    arrays.watchCrossings((bank) => this.stirAround(bank));
  }

  /** `tile` changed hands. */
  stir(tile: TileRef): void {
    this.stirAround(tile);
    for (const far of this.map.crossings(tile)) this.stirAround(far);
  }

  private stirAround(tile: TileRef): void {
    const { stirred, changes, cw } = this;
    const at = this.cellOf(tile) + cw;
    this.lastStirred = changes;
    stirred[at] = changes;
    stirred[at - 1] = changes;
    stirred[at + 1] = changes;
    stirred[at - cw] = changes;
    stirred[at + cw] = changes;
  }

  private cellOf(tile: TileRef): number {
    const x = tile % this.width;
    const y = (tile - x) / this.width;
    return (y >> CELL_BITS) * this.cw + (x >> CELL_BITS);
  }

  /** @param land the cells where `p` holds land. */
  of(p: Player, land: CellMap): BorderCells {
    const terrain = this.map.terrainVersion();
    const me = p.smallID();
    const known = this.known.get(me);
    this.me = me;
    this.player = p;
    if (
      known === undefined ||
      known.terrain !== terrain ||
      !this.sameSides(p, known.sides)
    ) {
      this.sides = new Map();
      const { cells, facing } = this.readAll(p);
      this.known.set(me, {
        since: ++this.changes,
        terrain,
        sides: this.sides,
        cells,
        facing,
        sorted: sortOut(cells, facing),
      });
    } else {
      this.sides = known.sides;
      this.readAgain(known, land);
    }
    return this.known.get(me)!.sorted;
  }

  /** Asked at each call: an alliance or a peace begins or ends unannounced. */
  private sameSides(p: Player, sides: Map<number, Side>): boolean {
    for (const [id, was] of sides) {
      if (this.sideBetween(p, id) !== was) return false;
    }
    return true;
  }

  /** What the border with the country of small id `id` is to `p`. */
  private sideBetween(p: Player, id: number): Side {
    const other = this.mg.playerBySmallID(id);
    if (!other.isPlayer()) return Facing.Enemy;
    if (p.isFriendly(other as Player)) return Facing.Ally;
    // Nobody can attack over it: it holds as few men as one with free land,
    // and they come back before the peace runs out.
    const left =
      this.mg.wars().peaceUntil(p, other as Player) - this.mg.ticks();
    return left > PEACE_WATCH_TICKS ? Facing.Wild : Facing.Enemy;
  }

  /** A border faces few neighbours: each is looked up once. */
  private sideOf(id: number): Side {
    let side = this.sides.get(id);
    if (side === undefined) {
      side = this.sideBetween(this.player!, id);
      this.sides.set(id, side);
    }
    return side;
  }

  private readAll(p: Player): { cells: number[]; facing: number[] } {
    const { scratch, width, cw } = this;
    const cells: number[] = [];
    const tiles = p.borderTiles().toArray();
    for (let i = 0; i < tiles.length; i++) {
      const t = tiles[i];
      const x = t % width;
      const c = (((t - x) / width) >> CELL_BITS) * cw + (x >> CELL_BITS);
      const before = scratch[c];
      const seen = this.facingOf(t, x, before);
      if (seen === before) continue;
      if (before === 0) cells.push(c);
      scratch[c] = seen;
    }
    cells.sort((a, b) => a - b);
    const facing: number[] = [];
    for (const c of cells) {
      facing.push(scratch[c]);
      scratch[c] = 0;
    }
    return { cells, facing };
  }

  /** Reads again the cells where something changed since `known`. */
  private readAgain(known: Known, land: CellMap): void {
    const { stirred, cw } = this;
    const { since } = known;
    // Asked again before anything moved anywhere.
    if (this.lastStirred < since) return;
    const again: number[] = [];
    for (let k = 0; k < land.length; k++) {
      const c = land.cells[k];
      if (c >= 0 && stirred[c + cw] >= since) again.push(c);
    }
    let lost = false;
    for (const c of known.cells) {
      if (stirred[c + cw] < since || land.has(c)) continue;
      lost = true;
      break;
    }
    known.since = ++this.changes;
    if (again.length === 0 && !lost) return;
    again.sort((a, b) => a - b);

    // Both lists are in order: the cells read again take their own places.
    const cells: number[] = [];
    const facing: number[] = [];
    let same = !lost;
    let k = 0;
    const readUpTo = (cell: number): void => {
      while (k < again.length && again[k] < cell) {
        const c = again[k++];
        const seen = this.readCell(c);
        if (seen === 0) continue;
        // It was no border cell before.
        same = false;
        cells.push(c);
        facing.push(seen);
      }
    };
    for (let i = 0; i < known.cells.length; i++) {
      const c = known.cells[i];
      readUpTo(c);
      let seen = known.facing[i];
      if (k < again.length && again[k] === c) {
        k++;
        seen = this.readCell(c);
        if (seen !== known.facing[i]) same = false;
      } else if (stirred[c + cw] >= since) {
        // Not one of its cells any more.
        continue;
      }
      if (seen === 0) continue;
      cells.push(c);
      facing.push(seen);
    }
    readUpTo(Infinity);
    if (same) return;
    known.cells = cells;
    known.facing = facing;
    known.sorted = sortOut(cells, facing);
  }

  private readCell(cell: number): number {
    const { state, width, me, cw } = this;
    const cx = cell % cw;
    const x0 = cx * CELL;
    const x1 = Math.min(width, x0 + CELL);
    const y0 = ((cell - cx) / cw) * CELL;
    const y1 = Math.min(this.map.height(), y0 + CELL);
    let seen = 0;
    for (let y = y0; y < y1; y++) {
      const row = y * width;
      for (let x = x0; x < x1; x++) {
        if ((state[row + x] & OWNER_BITS) !== me) continue;
        seen = this.facingOf(row + x, x, seen);
      }
    }
    return seen;
  }

  /** `seen`, and what own tile `t`, in column `x`, faces. */
  private facingOf(t: TileRef, x: number, seen: number): number {
    const { terrain, state, width, me } = this;
    let border = false;
    for (let side = 0; side < 4; side++) {
      let step = 0;
      if (side === 0) {
        if (t >= width) step = -width;
      } else if (side === 1) {
        if (t < state.length - width) step = width;
      } else if (side === 2) {
        if (x !== 0) step = -1;
      } else if (x !== width - 1) step = 1;
      if (step === 0) continue;
      const o = state[t + step] & OWNER_BITS;
      if (o === me) continue;
      border = true;
      const byte = terrain[t + step];
      if ((byte & LAND_BIT) === 0) {
        seen |= Facing.Coast;
        // One tile of the cell facing another bank is enough.
        if ((seen & Facing.Bank) !== 0) continue;
        const across = this.acrossWater(t, t + step);
        if (
          across === 0 ||
          (across > 0 && this.sideOf(across) !== Facing.Ally)
        ) {
          seen |= Facing.Bank;
        }
        continue;
      }
      if ((byte & IMPASSABLE_BITS) === IMPASSABLE_BITS) continue;
      seen |= this.facingLand(o);
    }
    if (!border) return seen;
    // An open bridge, or the ice, is a border like any other.
    for (const far of this.map.frontsAcross(t)) {
      const o = state[far] & OWNER_BITS;
      if (o !== me) seen |= this.facingLand(o);
    }
    return seen;
  }

  private facingLand(owner: number): number {
    return owner === 0 ? Facing.Wild : this.sideOf(owner);
  }

  /**
   * Whose land lies straight across the water from own tile `t`, looking
   * over its water neighbour `u`, within BANK_REACH tiles of water: that
   * owner's smallID, 0 for land of no one, -1 when there is none (open
   * water, ice, or our own other bank).
   */
  private acrossWater(t: TileRef, u: TileRef): number {
    const { terrain, state, width } = this;
    const step = u - t;
    const ux = u % width;
    // How far the map goes on that way.
    let room: number;
    if (step === 1) room = width - 1 - ux;
    else if (step === -1) room = ux;
    else {
      const uy = (u - ux) / width;
      room = step > 0 ? this.map.height() - 1 - uy : uy;
    }
    const reach = Math.min(BANK_REACH, room);
    let r = u;
    for (let i = 0; i < reach; i++) {
      r += step;
      const byte = terrain[r];
      if ((byte & LAND_BIT) === 0) continue;
      if ((byte & IMPASSABLE_BITS) === IMPASSABLE_BITS) return -1;
      const o = state[r] & OWNER_BITS;
      return o === this.me ? -1 : o;
    }
    return -1;
  }
}

function sortOut(cells: number[], facing: number[]): BorderCells {
  const enemy: number[] = [];
  const wild: number[] = [];
  const ally: number[] = [];
  const coast: number[] = [];
  const bank: number[] = [];
  for (let i = 0; i < cells.length; i++) {
    const c = cells[i];
    const seen = facing[i];
    if ((seen & Facing.Enemy) !== 0) enemy.push(c);
    if ((seen & Facing.Wild) !== 0) wild.push(c);
    if ((seen & Facing.Ally) !== 0) ally.push(c);
    if ((seen & Facing.Coast) !== 0) coast.push(c);
    if ((seen & Facing.Bank) !== 0) bank.push(c);
  }
  return { enemy, wild, ally, coast, bank };
}
