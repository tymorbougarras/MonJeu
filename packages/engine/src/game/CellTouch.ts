import type { GameMap, TileRef } from "@sovnation/engine-api/game/GameMap";
import { CELL } from "./ArmyCells";

/** The arrays of GameMapImpl, and what their bits say. */
interface MapArrays {
  readonly terrain: Uint8Array;
  readonly state: Uint16Array;
}
const LAND_BIT = 0x80;
/** Land of the greatest magnitude. */
const IMPASSABLE_BITS = 0x9f;
const OWNER_BITS = 0xfff;

/**
 * SovNation: where a country touches one other's land, or free land, inside
 * one cell of the armies. An attack looks at the few cells it fights in, not
 * at the whole border (Contacts) of a country thousands of tiles round.
 */
export class CellTouch {
  /** What read() found, up to `count`: a tile of ours, the one it touches. */
  count = 0;
  readonly ours: TileRef[] = [];
  readonly theirs: TileRef[] = [];
  private readonly terrain: Uint8Array;
  private readonly state: Uint16Array;
  private readonly width: number;
  private readonly height: number;

  /** @param cw how many cells wide the map is */
  constructor(
    private readonly map: GameMap,
    private readonly cw: number,
  ) {
    // Direct access, same precedent as ConnectedComponents.
    const arrays = map as unknown as MapArrays;
    this.terrain = arrays.terrain;
    this.state = arrays.state;
    this.width = map.width();
    this.height = map.height();
  }

  /**
   * The tiles of `me` in `cell`, row by row, each with those of `foe` (0: free
   * land) one can walk to from it: beside it, then over a crossing.
   */
  read(cell: number, me: number, foe: number): number {
    const { state, width } = this;
    const cx = cell % this.cw;
    const x0 = cx * CELL;
    const x1 = Math.min(width, x0 + CELL);
    const y0 = ((cell - cx) / this.cw) * CELL;
    const y1 = Math.min(this.height, y0 + CELL);
    this.count = 0;
    for (let y = y0; y < y1; y++) {
      const row = y * width;
      for (let x = x0; x < x1; x++) {
        if ((state[row + x] & OWNER_BITS) === me) this.around(row + x, x, foe);
      }
    }
    return this.count;
  }

  private around(t: TileRef, x: number, foe: number): void {
    const { state, width } = this;
    if (t >= width) this.look(t, t - width, foe);
    if (t < state.length - width) this.look(t, t + width, foe);
    if (x !== 0) this.look(t, t - 1, foe);
    if (x !== width - 1) this.look(t, t + 1, foe);
    for (const far of this.map.frontsAcross(t)) this.look(t, far, foe);
  }

  private look(t: TileRef, u: TileRef, foe: number): void {
    if ((this.state[u] & OWNER_BITS) !== foe) return;
    const byte = this.terrain[u];
    if ((byte & LAND_BIT) === 0) return;
    if ((byte & IMPASSABLE_BITS) === IMPASSABLE_BITS) return;
    this.ours[this.count] = t;
    this.theirs[this.count++] = u;
  }
}
