/**
 * What the year does to the ground, besides snow and ice: the mud of the
 * thaw, and what the seasons' events lay on it for a while, water over the
 * banks, a river gone dry, a wood on fire. Where, the engine says; here it is
 * only kept so that the picture (SeasonsPass) draws the squares that hold
 * some, and nothing at all elsewhere.
 */

import {
  type ByHalf,
  CLIMATE_CELL,
  type Climate,
  NO_FROST,
} from "@sovnation/engine-lib/game/Seasons";

/** What lies on a cell. The numbers are ground.frag.glsl's. */
export enum Laid {
  None,
  /** Water over the banks. */
  Flood,
  /** A river that has run dry. */
  Dry,
  /** Woods that burn, then what is left of them. */
  Fire,
}

/** Side of a square, cells of the climate, and tiles. */
export const SQUARE = 16;
export const SQUARE_TILES = SQUARE * CLIMATE_CELL;
/** How far the edge of what lies on a cell may wander from it, cells. */
const STRAYS = 3;
/** A cell's byte: what lies there, and whether it goes or has settled. */
const KIND = 0x07;
export const GOING = 0x08;
export const SETTLED = 0x10;
/** Under a flood, but dry: a military bridge keeps its way open there. */
export const KEPT = 0x20;
/** What a fire finds to burn there, in its upper bits: 0 grass, 7 a wood. */
export const MOST_FUEL = 7;
const FUEL_SHIFT = 5;
/** Seconds something takes to come in full and to go: the clock of a cell is
 *  a byte, so what is older is marked as settled before it comes round. */
export const COMES = 6;
const CLOCK = 256;
/** Fire has a longer story to tell. */
const LASTS: Record<Laid, number> = {
  [Laid.None]: 0,
  [Laid.Flood]: COMES,
  [Laid.Dry]: COMES,
  [Laid.Fire]: 90,
};

export class Soil {
  /** Squares across and down. */
  readonly across: number;
  readonly down: number;
  /** Two bytes a cell: what lies there, and the second it came or began to
   *  go. Made only once something does. */
  cells: Uint8Array | null = null;
  /** The cells changed since they were last sent: left, top, right, bottom. */
  changed: [number, number, number, number] | null = null;
  /** Squares that hold something laid, with how many cells of each kind. */
  readonly held = new Map<number, Uint16Array>();
  /** One more each time a square gets or loses a kind. */
  version = 0;
  private settledAt = -1;
  /** What came or goes and has not settled yet, the oldest first; fires, that
   *  last longer, apart. */
  private readonly unsettled = new Set<number>();
  private readonly alight = new Set<number>();
  /** The cells no flood covers, whatever lies there. */
  private kept: ReadonlySet<number> = new Set();
  /** For each square, the frosts of its land: a bit each. Made a few rows at
   *  a time once the first mud is near (chart). */
  private frosts: Uint8Array | null = null;
  private rows = 0;

  constructor(
    private readonly climate: Climate,
    /** Whether that cell has land. */
    private readonly hasLand: (cx: number, cy: number) => boolean,
  ) {
    this.across = Math.ceil(climate.width / SQUARE);
    this.down = Math.ceil(climate.height / SQUARE);
  }

  /** Squares with land beyond the frost `from` and up to `to`: what thaws.
   *  None as long as the frosts are not charted. */
  between(from: ByHalf, to: ByHalf): number[] {
    if (to[0] <= from[0] && to[1] <= from[1]) return [];
    const { frosts } = this;
    if (frosts === null || !this.charted) return [];
    const { across, down, climate } = this;
    const found: number[] = [];
    for (let row = 0; row < down; row++) {
      // The equator may cut through a square: either half will do.
      const north = row * SQUARE < climate.equator;
      const south = (row + 1) * SQUARE > climate.equator;
      for (let col = 0; col < across; col++) {
        const n = row * across + col;
        if (
          (north && this.has(frosts, n, from[0], to[0])) ||
          (south && this.has(frosts, n, from[1], to[1]))
        ) {
          found.push(n);
        }
      }
    }
    return found;
  }

  private has(frosts: Uint8Array, n: number, from: number, to: number) {
    const last = Math.min(NO_FROST - 1, Math.floor(to));
    for (let f = Math.max(0, Math.floor(from) + 1); f <= last; f++) {
      if (frosts[n * 32 + (f >> 3)] & (1 << (f & 7))) return true;
    }
    return false;
  }

  /** Whether the frosts of all the land are known. */
  get charted(): boolean {
    return this.rows >= this.climate.height;
  }

  /** Goes on with the frosts of the land, `rows` more; whether that was the
   *  last of them. */
  chart(rows: number): boolean {
    const { climate, across, down } = this;
    if (this.charted) return false;
    const frosts = (this.frosts ??= new Uint8Array(across * down * 32));
    const end = Math.min(climate.height, this.rows + rows);
    for (let cy = this.rows; cy < end; cy++) {
      const row = Math.floor(cy / SQUARE) * across;
      for (let cx = 0; cx < climate.width; cx++) {
        const f = climate.frost[cy * climate.width + cx];
        if (f === NO_FROST || !this.hasLand(cx, cy)) continue;
        frosts[(row + Math.floor(cx / SQUARE)) * 32 + (f >> 3)] |= 1 << (f & 7);
      }
    }
    this.rows = end;
    return this.charted;
  }

  /** What lies on a cell now. */
  at(cell: number): Laid {
    const byte = this.cells?.[cell * 2] ?? 0;
    if (byte & GOING || (byte & KIND) === Laid.None) return Laid.None;
    const what: Laid = byte & KIND;
    return what === Laid.Flood && byte & KEPT ? Laid.None : what;
  }

  /** From now on floods spare these cells, and no other. */
  keep(cells: ReadonlySet<number>): void {
    const before = this.kept;
    this.kept = cells;
    const bytes = this.cells;
    if (bytes === null) return;
    const flip = (cell: number) => {
      if ((bytes[cell * 2] & KIND) !== Laid.Flood) return;
      bytes[cell * 2] ^= KEPT;
      this.touch(cell);
    };
    for (const cell of before) if (!cells.has(cell)) flip(cell);
    for (const cell of cells) if (!before.has(cell)) flip(cell);
  }

  /** Something comes over `cells` at this second of the game. `fuel`: how much
   *  of a wood each is, 0..MOST_FUEL, for a fire. */
  lay(
    what: Laid,
    cells: Iterable<number>,
    second: number,
    fuel?: (cell: number) => number,
  ): void {
    const bytes = (this.cells ??= new Uint8Array(
      this.climate.width * this.climate.height * 2,
    ));
    for (const cell of cells) {
      const before = bytes[cell * 2];
      if ((before & (KIND | GOING)) === what) continue;
      if ((before & KIND) !== what) {
        if (before !== 0) this.count(cell, before & KIND, -1);
        this.count(cell, what, 1);
      }
      const burns = what === Laid.Fire ? (fuel?.(cell) ?? MOST_FUEL) : 0;
      const spared = what === Laid.Flood && this.kept.has(cell) ? KEPT : 0;
      this.set(cell, what | spared | (burns << FUEL_SHIFT), second);
    }
  }

  /** Which kinds a square holds, a bit to each: 1 << Laid. */
  kindsOf(square: number): number {
    const many = this.held.get(square);
    let kinds = 0;
    many?.forEach((m, what) => {
      if (m > 0) kinds |= 1 << what;
    });
    return kinds;
  }

  /** What lies on `cells` begins to go. */
  lift(cells: Iterable<number>, second: number): void {
    const bytes = this.cells;
    if (bytes === null) return;
    for (const cell of cells) {
      const before = bytes[cell * 2];
      if (before === 0 || before & GOING) continue;
      this.set(cell, (before & ~SETTLED) | GOING, second);
    }
  }

  /** The squares where something caught fire less than `within` seconds
   *  ago. */
  burning(second: number, within: number): Set<number> {
    const bytes = this.cells;
    const found = new Set<number>();
    if (bytes === null) return found;
    const { width } = this.climate;
    for (const cell of this.alight) {
      if ((bytes[cell * 2] & (KIND | GOING)) !== Laid.Fire) continue;
      const age = (Math.floor(second) - bytes[cell * 2 + 1]) & (CLOCK - 1);
      if (age > within) continue;
      const x = cell % width;
      const y = (cell - x) / width;
      found.add(Math.floor(y / SQUARE) * this.across + Math.floor(x / SQUARE));
    }
    return found;
  }

  /** What has come stays, what has gone is forgotten: `most` cells at a time,
   *  for half a continent may be under water. Ages are counted in whole
   *  seconds: once all is done, there is nothing to do until the next. */
  settle(second: number, most = Infinity): void {
    const now = Math.floor(second);
    if (now === this.settledAt) return;
    let all = true;
    for (const line of [this.unsettled, this.alight]) {
      let left = most;
      for (const cell of line) {
        if (left-- <= 0) {
          all = false;
          break;
        }
        // Those that follow came later still.
        if (!this.settles(cell, second)) break;
        line.delete(cell);
      }
    }
    if (all) this.settledAt = now;
  }

  /** Whether nothing about that cell will change by itself any more. */
  private settles(cell: number, second: number): boolean {
    const bytes = this.cells!;
    const byte = bytes[cell * 2];
    const age = (Math.floor(second) - bytes[cell * 2 + 1]) & (CLOCK - 1);
    if (byte & GOING) {
      if (age <= COMES) return false;
      bytes[cell * 2] = 0;
      this.count(cell, byte & KIND, -1);
    } else {
      if (age <= LASTS[(byte & KIND) as Laid]) return false;
      bytes[cell * 2] = byte | SETTLED;
    }
    this.touch(cell);
    return true;
  }

  private set(cell: number, byte: number, second: number): void {
    const bytes = this.cells!;
    bytes[cell * 2] = byte;
    bytes[cell * 2 + 1] = Math.floor(second) & (CLOCK - 1);
    // At the end of its line, wherever it was before.
    this.unsettled.delete(cell);
    this.alight.delete(cell);
    if ((byte & KIND) === Laid.Fire) this.alight.add(cell);
    else this.unsettled.add(cell);
    this.touch(cell);
  }

  private touch(cell: number): void {
    const x = cell % this.climate.width;
    const y = (cell - x) / this.climate.width;
    const c = (this.changed ??= [x, y, x + 1, y + 1]);
    c[0] = Math.min(c[0], x);
    c[1] = Math.min(c[1], y);
    c[2] = Math.max(c[2], x + 1);
    c[3] = Math.max(c[3], y + 1);
  }

  /** A cell is seen a little past its own square, as edges wander: the
   *  squares near it are held as well. */
  private count(cell: number, what: Laid, by: number): void {
    const x = cell % this.climate.width;
    const y = (cell - x) / this.climate.width;
    const left = Math.max(0, Math.floor((x - STRAYS) / SQUARE));
    const right = Math.min(this.across - 1, Math.floor((x + STRAYS) / SQUARE));
    const top = Math.max(0, Math.floor((y - STRAYS) / SQUARE));
    const bottom = Math.min(this.down - 1, Math.floor((y + STRAYS) / SQUARE));
    for (let row = top; row <= bottom; row++) {
      for (let col = left; col <= right; col++) {
        const n = row * this.across + col;
        let many = this.held.get(n);
        if (many === undefined) {
          this.held.set(n, (many = new Uint16Array(4)));
        }
        many[what] += by;
        // The first or the last of its kind there.
        if (many[what] !== (by > 0 ? 1 : 0)) continue;
        this.version++;
        if (by < 0 && many.every((m) => m === 0)) this.held.delete(n);
      }
    }
  }
}
