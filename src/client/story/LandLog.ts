import { BinaryReader } from "../replay/codec/BinaryReader";
import { BinaryWriter } from "../replay/codec/BinaryWriter";

/**
 * Who had which land since the game began, for the film: the map seen from
 * far, one tile in a few, as it first was and then what changed every few
 * seconds. It is told every tile that changes hands, which costs two lookups,
 * and writes a step of a few hundred bytes now and then.
 *
 * A long game is not kept in more steps than a short one: past MOST_STEPS two
 * neighbours become one, oldest first.
 */

/** One cell each 4.3 tiles of the great map. */
export const LAND_COLS = 960;
export const LAND_ROWS = 480;
export const MOST_STEPS = 420;

/** Small ids are 12 bits on the map (TileCodec.ts). */
const MOST_OWNER = 0xfff;

export interface LandStep {
  tick: number;
  /** Runs of cells by new owner (pack). */
  bytes: Uint8Array;
}

/** What the log knows of one cell. */
export interface CellPast {
  /** Its owner at the last step, 0 for nobody. */
  owner: number;
  /** Tick of the step that says so. */
  since: number;
  /** The first country that had it, 0 when none ever did. */
  first: number;
  /** How many times it went from a country to another. */
  taken: number;
}

/** The past of every cell, only made once somebody asks. */
interface Pasts {
  since: Uint32Array;
  first: Uint16Array;
  /** The last country that had it. */
  last: Uint16Array;
  taken: Uint8Array;
}

/** The first tile a cell stands for, along one side of the map. */
function samples(tiles: number, cells: number): Int16Array {
  const cellOf = new Int16Array(tiles).fill(-1);
  for (let c = 0; c < cells; c++) {
    cellOf[Math.floor(((c + 0.5) * tiles) / cells)] = c;
  }
  return cellOf;
}

/** Cells in rising order and their owners, as runs: ~3 bytes each. */
function pack(cells: readonly number[], ownerOf: (cell: number) => number) {
  const runs = new Map<number, number[]>();
  let owner = -1;
  let last = -2;
  let mine: number[] = [];
  for (const cell of cells) {
    const now = ownerOf(cell);
    if (now === owner && cell === last + 1) {
      mine[mine.length - 1]++;
    } else {
      owner = now;
      mine = runs.get(now) ?? [];
      if (mine.length === 0) runs.set(now, mine);
      mine.push(cell, 1);
    }
    last = cell;
  }
  const w = new BinaryWriter(1024);
  w.writeVarUint(runs.size);
  for (const [id, list] of runs) {
    w.writeVarUint(id);
    w.writeVarUint(list.length / 2);
    let at = 0;
    for (let i = 0; i < list.length; i += 2) {
      w.writeVarUint(list[i] - at);
      w.writeVarUint(list[i + 1]);
      at = list[i] + list[i + 1];
    }
  }
  return w.finish().slice();
}

/** Calls `see` for each run of a step. Throws on bytes that make no sense. */
export function readStep(
  bytes: Uint8Array,
  most: number,
  see: (from: number, to: number, owner: number) => void,
): void {
  const r = new BinaryReader(bytes);
  for (let owners = r.readVarUint(); owners > 0; owners--) {
    const owner = r.readVarUint();
    if (owner > MOST_OWNER) throw new RangeError(`owner ${owner}`);
    let at = 0;
    for (let n = r.readVarUint(); n > 0; n--) {
      const from = at + r.readVarUint();
      at = from + r.readVarUint();
      if (at > most) throw new RangeError(`cell ${at}`);
      see(from, at, owner);
    }
  }
}

/** A cell has another owner from this tick. */
function turn(p: Pasts, cell: number, owner: number, tick: number): void {
  p.since[cell] = tick;
  if (owner === 0) return;
  if (p.first[cell] === 0) p.first[cell] = owner;
  else if (p.last[cell] !== owner && p.taken[cell] < 255) p.taken[cell]++;
  p.last[cell] = owner;
}

export class LandLog {
  /** Who has each cell now. */
  readonly now: Uint16Array;
  readonly steps: LandStep[] = [];
  /** As the last step left them. */
  private readonly told: Uint16Array;
  private readonly colOf: Int16Array;
  private readonly rowOf: Int16Array;
  private readonly changed: number[] = [];
  private readonly isChanged: Uint8Array;
  /** The next two steps to be made one. */
  private oldest = 0;
  private pasts: Pasts | null = null;

  constructor(
    private readonly mapW: number,
    private readonly mapH: number,
    readonly cols = LAND_COLS,
    readonly rows = LAND_ROWS,
  ) {
    this.now = new Uint16Array(cols * rows);
    this.told = new Uint16Array(cols * rows);
    this.isChanged = new Uint8Array(cols * rows);
    this.colOf = samples(mapW, cols);
    this.rowOf = samples(mapH, rows);
  }

  /** The cell a tile stands for, -1 for most of them. */
  cellAt(tile: number): number {
    const x = tile % this.mapW;
    const col = this.colOf[x];
    if (col < 0) return -1;
    const row = this.rowOf[(tile - x) / this.mapW];
    return row < 0 ? -1 : row * this.cols + col;
  }

  /** The cell a tile is in. */
  cellNear(tile: number): number {
    const x = tile % this.mapW;
    const y = (tile - x) / this.mapW;
    return (
      Math.floor((y * this.rows) / this.mapH) * this.cols +
      Math.floor((x * this.cols) / this.mapW)
    );
  }

  /** A cell has this owner now: who had it, or -1 when nothing changed. */
  see(cell: number, owner: number): number {
    const before = this.now[cell];
    if (before === owner) return -1;
    this.now[cell] = owner;
    if (this.isChanged[cell] === 0) {
      this.isChanged[cell] = 1;
      this.changed.push(cell);
    }
    return before;
  }

  /** Reads the whole map: at the start, and after a resume. */
  seeAll(ownerAt: (tile: number) => number): void {
    const { cols, rows, mapW, mapH } = this;
    for (let row = 0, cell = 0; row < rows; row++) {
      const line = Math.floor(((row + 0.5) * mapH) / rows) * mapW;
      for (let col = 0; col < cols; col++, cell++) {
        const tile = line + Math.floor(((col + 0.5) * mapW) / cols);
        this.see(cell, ownerAt(tile));
      }
    }
  }

  /** Writes what changed since the last step, if anything did. */
  step(tick: number): void {
    const { changed, now, told, isChanged } = this;
    const moved: number[] = [];
    for (const cell of changed) {
      isChanged[cell] = 0;
      if (now[cell] === told[cell]) continue;
      told[cell] = now[cell];
      moved.push(cell);
    }
    changed.length = 0;
    if (moved.length === 0) return;
    moved.sort((a, b) => a - b);
    // Never before the last one: a save that lies about its tick would lose
    // the whole log.
    const last = this.steps[this.steps.length - 1]?.tick ?? 0;
    const at = Math.max(tick, last);
    this.steps.push({ tick: at, bytes: pack(moved, (cell) => now[cell]) });
    const { pasts } = this;
    if (pasts !== null) {
      for (const cell of moved) turn(pasts, cell, now[cell], at);
    }
    if (this.steps.length > MOST_STEPS) this.mergeOldest();
  }

  /** The first step says how it all began: it stays as it is. */
  private mergeOldest(): void {
    if (this.oldest + 2 >= this.steps.length) this.oldest = 0;
    const i = ++this.oldest;
    const [a, b] = [this.steps[i], this.steps[i + 1]];
    const owners = new Map<number, number>();
    for (const { bytes } of [a, b]) {
      readStep(bytes, this.now.length, (from, to, owner) => {
        for (let cell = from; cell < to; cell++) owners.set(cell, owner);
      });
    }
    const cells = [...owners.keys()].sort((x, y) => x - y);
    this.steps[i] = {
      tick: b.tick,
      bytes: pack(cells, (cell) => owners.get(cell)!),
    };
    this.steps.splice(i + 1, 1);
  }

  /**
   * What happened to the cell a tile is in, as of the last step. The first
   * call reads the whole log (a few ms); then it is only kept up to date.
   */
  past(x: number, y: number): CellPast & { cell: number } {
    this.pasts ??= this.readPasts();
    const { since, first, taken } = this.pasts;
    const col = Math.min(
      this.cols - 1,
      Math.floor((x * this.cols) / this.mapW),
    );
    const row = Math.min(
      this.rows - 1,
      Math.floor((y * this.rows) / this.mapH),
    );
    const cell = row * this.cols + col;
    return {
      cell,
      owner: this.told[cell],
      since: since[cell],
      first: first[cell],
      taken: taken[cell],
    };
  }

  private readPasts(): Pasts {
    const n = this.now.length;
    const pasts: Pasts = {
      since: new Uint32Array(n),
      first: new Uint16Array(n),
      last: new Uint16Array(n),
      taken: new Uint8Array(n),
    };
    for (const { tick, bytes } of this.steps) {
      readStep(bytes, n, (from, to, owner) => {
        for (let cell = from; cell < to; cell++) turn(pasts, cell, owner, tick);
      });
    }
    return pasts;
  }

  size(): number {
    return this.steps.reduce((n, s) => n + s.bytes.length, 0);
  }

  write(w: BinaryWriter): void {
    w.writeVarUint(this.cols);
    w.writeVarUint(this.rows);
    w.writeVarUint(this.steps.length);
    for (const { tick, bytes } of this.steps) {
      w.writeVarUint(tick);
      w.writeVarUint(bytes.length);
      w.writeBytes(bytes);
    }
  }

  /** The log of a save; throws when it is not one of this map's. */
  static read(r: BinaryReader, mapW: number, mapH: number): LandLog {
    const cols = r.readVarUint();
    const rows = r.readVarUint();
    if (cols !== LAND_COLS || rows !== LAND_ROWS) {
      throw new RangeError(`land log of ${cols}x${rows}`);
    }
    const log = new LandLog(mapW, mapH, cols, rows);
    const count = r.readVarUint();
    if (count > MOST_STEPS + 1) throw new RangeError(`${count} steps`);
    let last = -1;
    for (let i = 0; i < count; i++) {
      const tick = r.readVarUint();
      if (tick < last) throw new RangeError("steps out of order");
      last = tick;
      const bytes = r.readBytes(r.readVarUint()).slice();
      readStep(bytes, log.now.length, (from, to, owner) => {
        log.now.fill(owner, from, to);
      });
      log.steps.push({ tick, bytes });
    }
    log.told.set(log.now);
    return log;
  }
}
