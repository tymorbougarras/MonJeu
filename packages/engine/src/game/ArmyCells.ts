/**
 * Grids over the cells of an army (see ArmyField), for its breadth-first
 * searches: several run on most ticks, over every cell of a country, and
 * hash maps made them the dearest thing in the engine.
 *
 * A grid covers only the rectangle its cells lie in, with a rim of one empty
 * cell all round: a search looks at the 8 neighbours of any cell in it
 * without testing the edges.
 */

/** The map is cut into cells this many tiles wide and high (ArmyField). */
export const CELL = 8;
/** CELL as a power of two. */
export const CELL_BITS = 3;

/** Cells of room left on each side when a grid grows, so it seldom does. */
const GROWTH = 6;

/** The cells a player holds. */
export class HeldCells {
  /** Cell coordinates of the grid's first cell (its rim included). */
  x0 = 0;
  y0 = 0;
  w = 0;
  h = 0;
  /** 1 where the player holds land, row by row. */
  held = new Uint8Array(0);

  has(x: number, y: number): boolean {
    const gx = x - this.x0;
    const gy = y - this.y0;
    return (
      gx >= 0 &&
      gy >= 0 &&
      gx < this.w &&
      gy < this.h &&
      this.held[gy * this.w + gx] === 1
    );
  }

  add(x: number, y: number): void {
    this.cover(x, y);
    this.held[(y - this.y0) * this.w + (x - this.x0)] = 1;
  }

  delete(x: number, y: number): void {
    if (this.has(x, y)) {
      this.held[(y - this.y0) * this.w + (x - this.x0)] = 0;
    }
  }

  clear(): void {
    this.x0 = this.y0 = this.w = this.h = 0;
    this.held = new Uint8Array(0);
  }

  /** Grows the grid until (x, y) lies inside its rim. */
  private cover(x: number, y: number): void {
    const { x0, y0, w, h } = this;
    if (
      x > x0 &&
      y > y0 &&
      x < x0 + w - 1 &&
      y < y0 + h - 1 // (never true of an empty grid)
    ) {
      return;
    }
    const empty = w === 0;
    const minX = empty || x <= x0 ? x - 1 - GROWTH : x0;
    const minY = empty || y <= y0 ? y - 1 - GROWTH : y0;
    const maxX = empty || x >= x0 + w - 1 ? x + 1 + GROWTH : x0 + w - 1;
    const maxY = empty || y >= y0 + h - 1 ? y + 1 + GROWTH : y0 + h - 1;
    const nw = maxX - minX + 1;
    const nh = maxY - minY + 1;
    const held = new Uint8Array(nw * nh);
    for (let row = 0; row < h; row++) {
      held.set(
        this.held.subarray(row * w, (row + 1) * w),
        (row + y0 - minY) * nw + (x0 - minX),
      );
    }
    this.x0 = minX;
    this.y0 = minY;
    this.w = nw;
    this.h = nh;
    this.held = held;
  }
}

/** Rows of room left on each side when a CellMap's grid grows. */
const ROW_GROWTH = 2;

/**
 * A number for each of some cells: a Map from cell to number, in the order
 * they were put in too, that finds one without hashing. The armies ask it
 * tens of thousands of times a tick, cell after neighbouring cell.
 *
 * Its grid says where each cell stands in the lists; it covers whole rows of
 * the map, from the first to the last that has one.
 */
export class CellMap {
  /** The cells in order, -1 for one taken out, up to `length`. */
  cells = new Int32Array(8);
  /** What each of `cells` is given. */
  amounts = new Float64Array(8);
  length = 0;
  size = 0;
  /** By cell from `first` on: its place in the lists plus one, 0 for none. */
  private slots: Uint16Array | Int32Array = new Uint16Array(0);
  private first = 0;
  /** Loops under way: the lists are not packed meanwhile. */
  loops = 0;

  /** @param across how many cells wide the map is */
  constructor(private readonly across: number) {}

  get(cell: number): number | undefined {
    const i = cell - this.first;
    if (i < 0 || i >= this.slots.length) return undefined;
    const slot = this.slots[i];
    return slot === 0 ? undefined : this.amounts[slot - 1];
  }

  has(cell: number): boolean {
    const i = cell - this.first;
    return i >= 0 && i < this.slots.length && this.slots[i] !== 0;
  }

  /** What that cell and the eight around it have, together. */
  around(cell: number): number {
    if (this.size === 0) return 0;
    const { across, slots, amounts } = this;
    const x = cell % across;
    const left = x > 0 ? -1 : 0;
    const right = x < across - 1 ? 1 : 0;
    const middle = cell - this.first;
    let sum = 0;
    for (let at = middle - across; at <= middle + across; at += across) {
      if (at < 0 || at >= slots.length) continue;
      for (let i = at + left; i <= at + right; i++) {
        const slot = slots[i];
        if (slot !== 0) sum += amounts[slot - 1];
      }
    }
    return sum;
  }

  set(cell: number, amount: number): this {
    let i = cell - this.first;
    if (i < 0 || i >= this.slots.length) {
      this.cover(cell);
      i = cell - this.first;
    }
    const slot = this.slots[i];
    if (slot !== 0) {
      this.amounts[slot - 1] = amount;
      return this;
    }
    if (this.length === this.cells.length) this.makeRoom();
    this.cells[this.length] = cell;
    this.amounts[this.length] = amount;
    this.slots[i] = ++this.length;
    this.size++;
    return this;
  }

  delete(cell: number): boolean {
    const i = cell - this.first;
    if (i < 0 || i >= this.slots.length) return false;
    const slot = this.slots[i];
    if (slot === 0) return false;
    this.cells[slot - 1] = -1;
    this.slots[i] = 0;
    this.size--;
    return true;
  }

  clear(): void {
    for (let k = 0; k < this.length; k++) {
      const cell = this.cells[k];
      if (cell >= 0) this.slots[cell - this.first] = 0;
    }
    this.length = 0;
    this.size = 0;
  }

  forEach(fn: (amount: number, cell: number) => void): void {
    this.loops++;
    try {
      for (let k = 0; k < this.length; k++) {
        const cell = this.cells[k];
        if (cell >= 0) fn(this.amounts[k], cell);
      }
    } finally {
      this.loops--;
    }
  }

  entries(): CellLoop<[number, number]> {
    return new CellLoop(this, (k) => [this.cells[k], this.amounts[k]]);
  }

  keys(): CellLoop<number> {
    return new CellLoop(this, (k) => this.cells[k]);
  }

  values(): CellLoop<number> {
    return new CellLoop(this, (k) => this.amounts[k]);
  }

  [Symbol.iterator](): CellLoop<[number, number]> {
    return this.entries();
  }

  /** Packs the lists when half of them is empty, else doubles them. */
  private makeRoom(): void {
    if (this.loops > 0 || this.size * 2 > this.length) {
      const cells = new Int32Array(this.cells.length * 2);
      cells.set(this.cells);
      this.cells = cells;
      const amounts = new Float64Array(this.amounts.length * 2);
      amounts.set(this.amounts);
      this.amounts = amounts;
      if (cells.length > 0xffff && this.slots instanceof Uint16Array) {
        this.slots = Int32Array.from(this.slots);
      }
      return;
    }
    let n = 0;
    for (let k = 0; k < this.length; k++) {
      const cell = this.cells[k];
      if (cell < 0) continue;
      this.cells[n] = cell;
      this.amounts[n] = this.amounts[k];
      this.slots[cell - this.first] = ++n;
    }
    this.length = n;
  }

  /** Grows the grid until it has the row of `cell`. */
  private cover(cell: number): void {
    const { across, slots, first } = this;
    const row = Math.floor(cell / across);
    let top = Math.max(0, row - ROW_GROWTH);
    let bottom = row + ROW_GROWTH;
    if (slots.length > 0) {
      top = Math.min(top, first / across);
      bottom = Math.max(bottom, (first + slots.length) / across - 1);
    }
    const size = (bottom - top + 1) * across;
    const grown =
      slots instanceof Uint16Array
        ? new Uint16Array(size)
        : new Int32Array(size);
    this.first = top * across;
    if (slots.length > 0) grown.set(slots, first - this.first);
    this.slots = grown;
  }
}

/** One pass over a CellMap, as over a Map: it sees what changes on the way. */
class CellLoop<T> implements IterableIterator<T, undefined> {
  private k = 0;
  private over = false;

  constructor(
    private readonly map: CellMap,
    private readonly at: (k: number) => T,
  ) {
    map.loops++;
  }

  next(): IteratorResult<T, undefined> {
    while (!this.over && this.k < this.map.length) {
      const k = this.k++;
      if (this.map.cells[k] >= 0) return { value: this.at(k), done: false };
    }
    return this.return();
  }

  return(): IteratorReturnResult<undefined> {
    if (!this.over) this.map.loops--;
    this.over = true;
    return { value: undefined, done: true };
  }

  [Symbol.iterator](): this {
    return this;
  }
}

/** Shared by every search: they never overlap. */
let queue = new Int32Array(4096);

function growQueue(needed: number): void {
  if (queue.length >= needed) return;
  queue = new Int32Array(Math.max(needed, queue.length * 2));
}

/** From a cell of a grid `w` wide to the 8 around it. */
function aroundCell(w: number): number[] {
  return [-w - 1, -w, -w + 1, -1, 1, w - 1, w, w + 1];
}

/**
 * The landmasses of a player, cells joined to a neighbouring cell of its land
 * (8 ways): which one each cell belongs to, numbered from 0 in the order of
 * their first cell, row by row.
 */
export class CellLandmasses {
  private readonly x0: number;
  private readonly y0: number;
  private readonly w: number;
  private readonly h: number;
  /** The number of each cell's landmass plus one; 0 where it holds none. */
  private readonly numbers: Uint16Array;

  /** @param across how many cells wide the map is */
  constructor(
    land: HeldCells,
    private readonly across: number,
  ) {
    const { held, w } = land;
    this.x0 = land.x0;
    this.y0 = land.y0;
    this.w = w;
    this.h = land.h;
    const numbers = (this.numbers = new Uint16Array(held.length));
    growQueue(held.length);
    const q = queue;
    const around = aroundCell(w);
    let number = 0;
    for (let start = 0; start < held.length; start++) {
      if (held[start] === 0 || numbers[start] !== 0) continue;
      numbers[start] = ++number;
      q[0] = start;
      let n = 1;
      for (let k = 0; k < n; k++) {
        for (let side = 0; side < 8; side++) {
          const j = q[k] + around[side];
          if (held[j] === 0 || numbers[j] !== 0) continue;
          numbers[j] = number;
          q[n++] = j;
        }
      }
    }
  }

  /** The number of the landmass of `cell`, undefined where it holds none. */
  get(cell: number): number | undefined {
    const number = this.at(cell % this.across, Math.floor(cell / this.across));
    return number < 0 ? undefined : number;
  }

  /** That of the cell at (x, y), -1 where it holds none. */
  at(x: number, y: number): number {
    const gx = x - this.x0;
    const gy = y - this.y0;
    if (gx < 0 || gy < 0 || gx >= this.w || gy >= this.h) return -1;
    return this.numbers[gy * this.w + gx] - 1;
  }
}

/**
 * Walks on from the `n` cells of the queue, in turn, over every cell of `held`
 * that has no steps yet, until none is left or `stop`, asked before each ring
 * of cells, says so. Returns how many the queue has then.
 */
function spread(
  held: Uint8Array,
  steps: Uint16Array,
  w: number,
  n: number,
  stop: (() => boolean) | null = null,
): number {
  const q = queue;
  const around = aroundCell(w);
  let ring = 0;
  for (let k = 0; k < n; k++) {
    const i = q[k];
    const d = steps[i] + 1;
    if (stop !== null && d !== ring) {
      ring = d;
      if (stop()) return n;
    }
    for (let side = 0; side < 8; side++) {
      const j = i + around[side];
      if (steps[j] !== 0 || held[j] === 0) continue;
      steps[j] = d;
      q[n++] = j;
    }
  }
  return n;
}

/**
 * How many steps each cell of a player lies from a set of goals, walking
 * from cell to neighbouring cell (8 ways) over the player's own.
 */
export class CellDistances {
  private x0 = 0;
  private y0 = 0;
  private w = 0;
  private h = 0;
  /** Steps plus one; 0 where no goal can be reached. */
  private steps = new Uint16Array(0);
  /** Whether it says how far every cell lies (see from()). */
  whole = true;

  /** @param across how many cells wide the map is */
  constructor(private readonly across: number) {}

  /** The steps from `cell`, undefined where no goal can be reached. */
  get(cell: number): number | undefined {
    const d = this.at(cell % this.across, Math.floor(cell / this.across));
    return d < 0 ? undefined : d;
  }

  has(cell: number): boolean {
    return this.at(cell % this.across, Math.floor(cell / this.across)) >= 0;
  }

  /** The steps from the cell at (x, y), -1 where no goal can be reached. */
  at(x: number, y: number): number {
    const gx = x - this.x0;
    const gy = y - this.y0;
    if (gx < 0 || gy < 0 || gx >= this.w || gy >= this.h) return -1;
    return this.steps[gy * this.w + gx] - 1;
  }

  /**
   * Every distance to `goals`, over the cells held now. Those of `shun` are
   * only walked through by who has no other way: the steps count the way round.
   * Given the cells some walk `from`, and with nothing to shun, it may stop
   * once it has reached them all: those are as far as they are in the whole,
   * and every cell nearer the goals is known too.
   */
  static from(
    land: HeldCells,
    goals: readonly number[],
    across: number,
    shun: readonly number[] = [],
    from: readonly number[] | null = null,
  ): CellDistances {
    const out = new CellDistances(across);
    out.fit(land);
    const { steps, x0, y0, w } = out;
    const { held } = land;
    // Each cell enters the queue once.
    growQueue(held.length);
    let n = 0;
    for (const g of goals) {
      const x = g % across;
      const y = Math.floor(g / across);
      if (!land.has(x, y)) continue;
      const i = (y - y0) * w + (x - x0);
      if (steps[i] !== 0) continue;
      steps[i] = 1;
      queue[n++] = i;
    }
    if (shun.length > 0) {
      const open = held.slice();
      for (const c of shun) {
        open[(Math.floor(c / across) - y0) * w + (c % across) - x0] = 0;
      }
      n = spread(open, steps, w, n);
    }
    if (from === null || shun.length > 0) {
      spread(held, steps, w, n);
      return out;
    }
    let reached = 0;
    spread(held, steps, w, n, () => {
      while (reached < from.length && out.has(from[reached])) reached++;
      out.whole = reached < from.length;
      return !out.whole;
    });
    return out;
  }

  /**
   * Updates whole distances after the player gained `cells` (and lost none):
   * each takes its best neighbour's distance plus one, and any shorter way
   * it opens spreads on. The result equals from() run afresh (shortest
   * distances are unique), so a restored game, which runs it afresh, walks
   * the same way.
   */
  extend(land: HeldCells, cells: readonly number[]): void {
    if (cells.length === 0) return;
    this.fit(land);
    const { steps, w } = this;
    const { held } = land;
    const todo: number[] = [];
    for (const c of cells) {
      const x = c % this.across;
      const y = Math.floor(c / this.across);
      if (!land.has(x, y)) continue;
      const i = (y - this.y0) * w + (x - this.x0);
      if (steps[i] !== 0) continue;
      let best = 0;
      for (let row = i - w; row <= i + w; row += w) {
        for (let j = row - 1; j <= row + 1; j++) {
          const s = steps[j];
          if (s !== 0 && (best === 0 || s < best)) best = s;
        }
      }
      if (best === 0) continue;
      steps[i] = best + 1;
      todo.push(i);
    }
    for (let k = 0; k < todo.length; k++) {
      const i = todo[k];
      const d = steps[i] + 1;
      for (let row = i - w; row <= i + w; row += w) {
        for (let j = row - 1; j <= row + 1; j++) {
          if (held[j] === 0) continue;
          const old = steps[j];
          if (old !== 0 && old <= d) continue;
          steps[j] = d;
          todo.push(j);
        }
      }
    }
  }

  /** Covers the same rectangle as `land`, whose grid only ever grows. */
  private fit(land: HeldCells): void {
    const { x0, y0, w, h } = this;
    if (x0 === land.x0 && y0 === land.y0 && w === land.w && h === land.h) {
      return;
    }
    const steps = new Uint16Array(land.w * land.h);
    for (let row = 0; row < h; row++) {
      steps.set(
        this.steps.subarray(row * w, (row + 1) * w),
        (row + y0 - land.y0) * land.w + (x0 - land.x0),
      );
    }
    this.x0 = land.x0;
    this.y0 = land.y0;
    this.w = land.w;
    this.h = land.h;
    this.steps = steps;
  }
}
