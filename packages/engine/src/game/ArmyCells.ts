/**
 * Grids over the cells of an army (see ArmyField), for its breadth-first
 * searches: several run on most ticks, over every cell of a country, and
 * hash maps made them the dearest thing in the engine.
 *
 * A grid covers only the rectangle its cells lie in, with a rim of one empty
 * cell all round: a search looks at the 8 neighbours of any cell in it
 * without testing the edges.
 */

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
    const gx = (cell % this.across) - this.x0;
    const gy = Math.floor(cell / this.across) - this.y0;
    if (gx < 0 || gy < 0 || gx >= this.w || gy >= this.h) return undefined;
    const number = this.numbers[gy * this.w + gx];
    return number === 0 ? undefined : number - 1;
  }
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

  /** Every distance to `goals`, over the cells held now. */
  static from(
    land: HeldCells,
    goals: readonly number[],
    across: number,
  ): CellDistances {
    const out = new CellDistances(across);
    out.fit(land);
    const { steps, w } = out;
    const { held } = land;
    // Each cell enters the queue once.
    growQueue(held.length);
    const q = queue;
    let n = 0;
    for (const g of goals) {
      const x = g % across;
      const y = Math.floor(g / across);
      if (!land.has(x, y)) continue;
      const i = (y - out.y0) * w + (x - out.x0);
      if (steps[i] !== 0) continue;
      steps[i] = 1;
      q[n++] = i;
    }
    const around = aroundCell(w);
    for (let k = 0; k < n; k++) {
      const i = q[k];
      const d = steps[i] + 1;
      for (let side = 0; side < 8; side++) {
        const j = i + around[side];
        if (held[j] === 0 || steps[j] !== 0) continue;
        steps[j] = d;
        q[n++] = j;
      }
    }
    return out;
  }

  /**
   * Updates the distances after the player gained `cells` (and lost none):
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
