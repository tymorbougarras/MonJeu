import type { LandStep } from "../LandLog";
import { LAND_COLS, LAND_ROWS, readStep } from "../LandLog";

/**
 * The world of the film at one moment: whose each cell of the land log is,
 * painted in the map's own colours over the map's own ground, once for the
 * whole world (a pixel a cell) and once for the close shots (two by two). It
 * only paints again what changed.
 */

export type Rgb = readonly [number, number, number];

/** A picture of the ground: RGBA rows. */
export interface Ground {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

export interface Tones {
  fill: Rgb;
  edge: Rgb;
}

const COLS = LAND_COLS;
const CELLS = LAND_COLS * LAND_ROWS;
/** As on the map (territoryAlpha and territorySaturation). */
const FILL = 0.588;
const SATURATION = 0.85;
/** How much of the border's own colour a border cell takes. */
const EDGE_FAR = 0.36;
const EDGE_NEAR = 0.7;
/** A river or a lake no wider than this, in cells, is no border. */
const ACROSS = 3;
export const rgb = (r: number, g: number, b: number) =>
  (0xff000000 | (b << 16) | (g << 8) | r) >>> 0;

/** The one line drawn around the player's land, to follow it by eye. */
const MINE: Rgb = [246, 208, 118];
export const MINE_PX = rgb(MINE[0], MINE[1], MINE[2]);
/** Seconds the land that has just been taken glows. */
export const GLOW = { war: 0.6, peace: 0.3 } as const;

/** 0..1 of each pixel's turn: pixel art shades with dots. */
export const SIEVE = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map(
  (n) => (n + 0.5) / 16,
);

/** A picture's pixels, a number each. */
export function whole(d: Uint8ClampedArray): Uint32Array {
  return new Uint32Array(d.buffer, d.byteOffset, d.byteLength >> 2);
}

/** `a` of the colour over what is there. */
export function mixed(under: number, [r, g, b]: Rgb, a: number): number {
  const ur = under & 255;
  const ug = (under >> 8) & 255;
  const ub = (under >> 16) & 255;
  return rgb(
    (ur + (r - ur) * a + 0.5) | 0,
    (ug + (g - ug) * a + 0.5) | 0,
    (ub + (b - ub) * a + 0.5) | 0,
  );
}

/** Two octaves of soft noise and a grain, in ten bits: the order in which
 *  the cells of a step change hands, in patches rather than in rows. */
function turnOf(cell: number): number {
  const x = cell % COLS;
  const y = (cell - x) / COLS;
  const hash = (a: number, b: number) => {
    let h = Math.imul(a, 374761393) + Math.imul(b, 668265263);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };
  const soft = (step: number) => {
    const [gx, gy] = [Math.floor(x / step), Math.floor(y / step)];
    const [fx, fy] = [x / step - gx, y / step - gy];
    const top = hash(gx, gy) * (1 - fx) + hash(gx + 1, gy) * fx;
    const low = hash(gx, gy + 1) * (1 - fx) + hash(gx + 1, gy + 1) * fx;
    return top * (1 - fy) + low * fy;
  };
  const v = soft(9) * 0.6 + hash(x + 7, y + 3) * 0.4;
  return Math.max(0, Math.min(1, (v - 0.15) / 0.7));
}

export class FilmLand {
  readonly owner = new Uint16Array(CELLS);
  readonly far = new Uint32Array(CELLS);
  readonly near: Uint32Array;
  /** Cells each country has. */
  readonly has = new Map<number, number>();
  /** The cells that glow, since when, and whether they were somebody's. */
  readonly glowing: number[] = [];
  readonly lit = new Float32Array(CELLS).fill(-1);
  readonly war = new Uint8Array(CELLS);

  private readonly groundFar: Uint32Array;
  private readonly groundNear: Uint32Array;
  /** Steps wholly there, and the cells of the next one still to come. */
  private done = 0;
  private waiting: {
    turn: Float32Array;
    cell: Uint32Array;
    to: Uint16Array;
    next: number;
  } | null = null;
  private readonly dirty: number[] = [];
  private readonly isDirty = new Uint8Array(CELLS);

  constructor(
    private readonly steps: readonly LandStep[],
    ground: Ground,
    groundNear: Ground,
    private readonly tones: ReadonlyMap<number, Tones>,
    /** The player, 0 for none. */
    private readonly me = 0,
  ) {
    if (ground.width !== COLS || groundNear.width !== COLS * 2) {
      throw new RangeError(`ground of ${ground.width}, ${groundNear.width}`);
    }
    this.groundFar = whole(ground.data);
    this.groundNear = whole(groundNear.data);
    this.near = new Uint32Array(CELLS * 4);
    this.reset();
  }

  /** Back to the first day. */
  reset(): void {
    this.owner.fill(0);
    this.far.set(this.groundFar);
    this.near.set(this.groundNear);
    this.has.clear();
    this.glowing.length = 0;
    this.lit.fill(-1);
    this.done = 0;
    this.waiting = null;
  }

  /** Forward to a tick of the game, `now` in the film. */
  advance(tick: number, now: number): void {
    const { steps } = this;
    while (this.done < steps.length && steps[this.done].tick <= tick) {
      this.finish(now);
    }
    if (this.done < steps.length) {
      const from = this.done === 0 ? steps[0].tick : steps[this.done - 1].tick;
      const to = steps[this.done].tick;
      const part = to > from ? (tick - from) / (to - from) : 1;
      if (this.done > 0 && part > 0) this.part(part, now);
    }
    this.paint();
  }

  /** The cells of the next step in the order they change. */
  private open() {
    const cells: number[] = [];
    const owners: number[] = [];
    readStep(this.steps[this.done].bytes, CELLS, (from, to, owner) => {
      for (let c = from; c < to; c++) {
        cells.push(c);
        owners.push(owner);
      }
    });
    const turns = cells.map(turnOf);
    const order = cells.map((_, i) => i).sort((a, b) => turns[a] - turns[b]);
    return {
      turn: Float32Array.from(order, (i) => turns[i]),
      cell: Uint32Array.from(order, (i) => cells[i]),
      to: Uint16Array.from(order, (i) => owners[i]),
      next: 0,
    };
  }

  private part(part: number, now: number): void {
    const w = (this.waiting ??= this.open());
    while (w.next < w.cell.length && w.turn[w.next] <= part) {
      this.give(w.cell[w.next], w.to[w.next], now);
      w.next++;
    }
  }

  private finish(now: number): void {
    if (this.waiting !== null) this.part(2, now);
    else {
      const first = this.done === 0;
      readStep(this.steps[this.done].bytes, CELLS, (from, to, owner) => {
        for (let c = from; c < to; c++) this.give(c, owner, first ? -9 : now);
      });
    }
    this.waiting = null;
    this.done++;
  }

  private give(cell: number, to: number, now: number): void {
    const from = this.owner[cell];
    if (from === to) return;
    this.owner[cell] = to;
    if (from !== 0) this.has.set(from, this.has.get(from)! - 1);
    if (to !== 0) this.has.set(to, (this.has.get(to) ?? 0) + 1);
    if (this.lit[cell] < 0) this.glowing.push(cell);
    this.lit[cell] = Math.max(0, now);
    this.war[cell] = from !== 0 && to !== 0 ? 1 : 0;
    this.touch(cell);
    for (let k = 1; k <= ACROSS; k++) {
      this.touch(cell - k);
      this.touch(cell + k);
      this.touch(cell - k * COLS);
      this.touch(cell + k * COLS);
    }
  }

  private touch(cell: number): void {
    if (cell < 0 || cell >= CELLS || this.isDirty[cell] !== 0) return;
    this.isDirty[cell] = 1;
    this.dirty.push(cell);
  }

  /** Forgets the glows that are out. */
  cool(now: number): void {
    const { glowing, lit, war } = this;
    let kept = 0;
    for (const cell of glowing) {
      const lasts = war[cell] !== 0 ? GLOW.war : GLOW.peace;
      if (now - lit[cell] < lasts) glowing[kept++] = cell;
      else lit[cell] = -1;
    }
    glowing.length = kept;
  }

  private readonly shades = new Map<number, Tones>();
  private shade(id: number): Tones | undefined {
    let t = this.shades.get(id);
    if (t === undefined) {
      const own = this.tones.get(id);
      if (own === undefined) return undefined;
      const [r, g, b] = own.fill;
      const grey = 0.299 * r + 0.587 * g + 0.114 * b;
      const of = (v: number) => grey + (v - grey) * SATURATION;
      t = { fill: [of(r), of(g), of(b)], edge: own.edge };
      this.shades.set(id, t);
    }
    return t;
  }

  /** Whether a country ends on this side of a cell of its own. */
  private ends(cell: number, id: number, way: number): boolean {
    for (let k = 1, at = cell + way; k <= ACROSS; k++, at += way) {
      const o = this.owner[at];
      if (o === id) return false;
      if (o !== 0) return true;
    }
    return true;
  }

  private paint(): void {
    const { owner, far, near, groundFar, groundNear, isDirty } = this;
    const wide = COLS * 2;
    for (const cell of this.dirty) {
      isDirty[cell] = 0;
      const id = owner[cell];
      const x = cell % COLS;
      const at = ((cell - x) / COLS) * 2 * wide + x * 2;
      const tones = id === 0 ? undefined : this.shade(id);
      if (tones === undefined) {
        far[cell] = groundFar[cell];
        near[at] = groundNear[at];
        near[at + 1] = groundNear[at + 1];
        near[at + wide] = groundNear[at + wide];
        near[at + wide + 1] = groundNear[at + wide + 1];
        continue;
      }
      const west = x > 0 && this.ends(cell, id, -1);
      const east = x < COLS - 1 && this.ends(cell, id, 1);
      const north = cell >= COLS && this.ends(cell, id, -COLS);
      const south = cell < CELLS - COLS && this.ends(cell, id, COLS);
      const isMine = id === this.me;
      let c = mixed(groundFar[cell], tones.fill, FILL);
      if (west || east || north || south) {
        c = isMine ? MINE_PX : mixed(c, tones.edge, EDGE_FAR);
      }
      far[cell] = c;
      for (let k = 0; k < 4; k++) {
        const i = at + (k & 1) + (k >> 1) * wide;
        const isEdge =
          ((k & 1) === 0 ? west : east) || (k >> 1 === 0 ? north : south);
        const p = mixed(groundNear[i], tones.fill, FILL);
        near[i] = !isEdge
          ? p
          : isMine
            ? MINE_PX
            : mixed(p, tones.edge, EDGE_NEAR);
      }
    }
    this.dirty.length = 0;
  }
}
