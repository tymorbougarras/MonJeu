/**
 * WarScars — what a long war leaves on the ground along its front: dust, shell
 * holes and, where the line has held, trenches on both sides of it. The
 * drawing's own count of how long each stretch has been fought over: no rule
 * of the game reads it.
 *
 * The map is cut into the squares of FrontLines. One that is fought over wears
 * out, and heals in peace. Its marks follow the line, a few tiles deep, each
 * with a rank: a mark is seen when its square is worn enough for it, so the
 * ground is torn up mark by mark and heals the same way.
 */

import { CELL, type Stretch } from "../effects/FrontLines";
import { dice, smooth } from "../places/Dice";

/** What lies on a tile (traces.frag.glsl). */
export const enum Mark {
  None = 0,
  Dust = 1,
  /** A shell hole: its side in the shade, its bottom, its side in the sun. */
  Shade = 2,
  Pit = 3,
  Sun = 4,
  Trench = 5,
  /** The earth thrown up in front of it. */
  Bank = 6,
}
/** A mark and its rank in one byte: the rank in the upper half. */
const byte = (mark: Mark, rank: number) =>
  (Math.max(0, Math.min(15, Math.round(rank))) << 4) | mark;
export const markOf = (b: number): Mark => b & 15;
export const rankOf = (b: number): number => b >> 4;

/** What a war has left on a tile, for whoever points at it. */
export interface Trace {
  mark: "dust" | "crater" | "trench";
  /** The tick they last fought there. */
  since: number;
  /** They still do. */
  fresh: boolean;
}
const NAMES: Readonly<Record<Mark, Trace["mark"] | null>> = {
  [Mark.None]: null,
  [Mark.Dust]: "dust",
  [Mark.Shade]: "crater",
  [Mark.Pit]: "crater",
  [Mark.Sun]: "crater",
  [Mark.Trench]: "trench",
  [Mark.Bank]: "trench",
};

/** Squares that can bear marks at once; the most healed make room. */
export const SLOTS = 4096;
export const TILES = CELL * CELL;
const ROW = 8192;

/** Ticks between two looks at the fronts. */
const EVERY = 5;
/** Below this heat (warHeat.ts) an army just walks in. Most wars of a late
 *  game are between this and a skirmish: it is their length that counts. */
const FOUGHT = 0.05;
/** Wear a tick for a fight of heat 1: a furnace tears it all up in 30 s, a
 *  small war in a minute as much as it ever will. */
const WEARS = 0.0028;
/** A fight only wears the ground so far, by its heat. */
const reach = (heat: number) => Math.min(1, 0.3 + heat * 1.6);
/** Ticks of quiet before it heals, and those it takes from the worst. */
const QUIET = 200;
const HEALS = 2700;

/** Ticks a line has to stay in a square before it leaves anything, before
 *  anybody digs, and between two looks at where it is now. */
const MARKS_AFTER = 60;
const DIGS_AFTER = 260;
const LOOKS_EVERY = 100;
/** Lines looked at each time at most: in a world on fire, and in a game taken
 *  up again, each one waits for its turn. */
const LOOKS = 16;
/** How deep the front is on each side, and how far behind the line they dig,
 *  tiles from the enemy (1: right on the line). */
const BAND = 5;
const BEHIND = 3;
/** Ranks a mark loses at each look once the line has moved away from it. */
const OLDER = 8;
/** A line has moved when it has gained so many tiles in a short while (a gain
 *  is forgotten little by little), or left this share of its marks behind: the
 *  ground it is on now has seen little yet, nobody has dug there, and what it
 *  had worn is this much less. */
const GAINED = 4;
const FORGETS = 0.97;
/** Of Stretch.pace, what is really taken in one tick: it is a sum that fades. */
const A_TICK = 0.14;
const MOVED = 0.4;
const FRESH = 0.3;
/** Where the war has only moved on, the ground heals this much sooner than in
 *  peace: a front is a line, not all the ground it has crossed. */
const MOVED_ON = 14;
/** Clear ground left around whatever is built, tiles. */
const MARGIN = 1;

/** Ground, in tiles. */
export interface Ground {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Scar {
  readonly key: number;
  /** Its first tile. */
  readonly x: number;
  readonly y: number;
  /** Where its marks are kept. */
  readonly slot: number;
  /** Whose war it is. */
  sides: readonly [number, number];
  /** 0..1 */
  worn: number;
  /** When it was last fought over, ticks. */
  fought: number;
  /** Ticks they have fought here, and at the last look at its line. */
  held: number;
  looked: number;
  /** Tiles one of the two has gained here lately. */
  gained: number;
  /** The war has moved on from here, it isn't over. */
  passed: boolean;
}

/** How far from a square its line may leave marks: a hole at the back of it. */
const REACH = BAND + 2;
/** The land looked at around a square, to find the line. */
const EDGE = REACH + 2;
const SPAN = CELL + EDGE * 2;
const AREA = SPAN * SPAN;
/** To the keys of the eight squares around one. */
const NEXT_TO = [1, -1, ROW, -ROW, ROW + 1, -ROW - 1, ROW - 1, 1 - ROW];
/** To the eight tiles around one. */
const AROUND = [1, -1, SPAN, -SPAN, SPAN + 1, -SPAN - 1, SPAN - 1, 1 - SPAN];

/** The dust lies the same way on each DUST x DUST tiles: how it falls on a
 *  tile and how thick it is around there, 0..1 (made once). */
const DUST = 64;
let dust: Float32Array | null = null;
function dustTable(): Float32Array {
  const table = new Float32Array(DUST * DUST * 2);
  for (let i = 0; i < DUST * DUST; i++) {
    const x = i % DUST;
    const y = Math.floor(i / DUST);
    table[i * 2] = dice(x, y, 931);
    table[i * 2 + 1] = smooth(x / 7, y / 7, 930);
  }
  return table;
}
/** Shell holes keep this far apart, tiles: one place for each. */
const APART = 5;

/** Shell holes, seen from above with the sun in the upper left. */
const SMALL: readonly (readonly Mark[])[] = [
  [Mark.Shade, Mark.Pit],
  [Mark.Pit, Mark.Sun],
];
const LARGE: readonly (readonly Mark[])[] = [
  [Mark.None, Mark.Shade, Mark.Shade, Mark.None],
  [Mark.Shade, Mark.Pit, Mark.Pit, Mark.Sun],
  [Mark.None, Mark.Sun, Mark.Sun, Mark.None],
];

export class WarScars {
  readonly scars = new Map<number, Scar>();
  /** The marks of all squares, TILES bytes each, one after the other. */
  readonly marks = new Uint8Array(SLOTS * TILES);
  /** Slots whose marks have changed since they were last taken. */
  readonly changed = new Set<number>();
  private readonly free: number[] = [];
  private next = 0;
  private last = -1;
  private readonly owners = new Uint16Array(AREA);
  /** Tiles to the enemy's land, and to that of anybody else (measure). */
  private readonly away = new Uint8Array(AREA);
  private readonly near = new Uint8Array(AREA);
  /** The marks to lay. */
  private readonly plan = new Uint8Array(AREA);
  private readonly queue = new Uint16Array(AREA);
  /** Stretches fought over, and lines that may still be looked at now. */
  private fights = 0;
  private looks = 0;

  constructor(
    /** smallID of the tile's owner; 0 for nobody's, water and off the map. */
    private readonly ownerAt: (x: number, y: number) => number,
    /** What is built in that square of so many tiles: it stays clear. */
    private readonly builtIn: (
      x: number,
      y: number,
      side: number,
    ) => Iterable<Ground> = () => [],
  ) {}

  clear(): void {
    this.scars.clear();
    this.free.length = 0;
    this.next = 0;
    this.last = -1;
  }

  /** The mark that is seen on a tile, or right beside it: a trench is a pixel
   *  or two wide. */
  markAt(x: number, y: number): Trace | null {
    let best: Trace | null = null;
    for (let j = -1; j <= 1; j++) {
      for (let i = -1; i <= 1; i++) {
        const trace = this.on(x + i, y + j);
        if (trace === null) continue;
        if (i === 0 && j === 0 && trace.mark !== "dust") return trace;
        if (best === null || best.mark === "dust") best = trace;
      }
    }
    return best;
  }

  private on(x: number, y: number): Trace | null {
    const [cx, cy] = [Math.floor(x / CELL), Math.floor(y / CELL)];
    const scar = this.scars.get(cy * ROW + cx);
    if (scar === undefined || x < 0 || y < 0) return null;
    const b = this.marks[scar.slot * TILES + (y - scar.y) * CELL + x - scar.x];
    // Hidden as long as the ground isn't worn enough (traces.frag.glsl).
    if (scar.worn * 16 <= rankOf(b)) return null;
    const mark = NAMES[markOf(b)];
    if (mark === null) return null;
    const fresh = !scar.passed && this.last - scar.fought <= QUIET;
    return { mark, since: scar.fought, fresh };
  }

  /** Once a tick. True when what is seen may have changed. */
  tick(now: number, stretches: Iterable<Stretch>): boolean {
    // A game begun again, or gone back in a replay.
    if (now < this.last) this.clear();
    if (this.last >= 0 && now - this.last < EVERY) return false;
    const had = this.scars.size;
    const ticks = this.last < 0 ? EVERY : Math.min(50, now - this.last);
    this.last = now;
    const wait = Math.max(LOOKS_EVERY, (this.fights / LOOKS) * EVERY);
    this.fights = 0;
    this.looks = LOOKS;
    for (const s of stretches) {
      if (s.loser === 0 || s.heat < FOUGHT) continue;
      this.fights++;
      this.fight(s, now, ticks, wait);
    }
    for (const scar of this.scars.values()) {
      if (now - scar.fought <= QUIET) continue;
      scar.passed ||= this.stillNear(scar, now);
      scar.worn -= (ticks / HEALS) * (scar.passed ? MOVED_ON : 1);
      scar.held = Math.max(0, scar.held - ticks);
      scar.looked = Math.min(scar.looked, scar.held);
      if (scar.worn <= 0) this.forget(scar);
    }
    return had > 0 || this.scars.size > 0;
  }

  private fight(s: Stretch, now: number, ticks: number, wait: number) {
    const cx = Math.floor(s.x / CELL);
    const cy = Math.floor(s.y / CELL);
    const scar = this.at(cx, cy, now, s.taker, s.loser);
    if (scar === null) return;
    if (scar.sides[0] !== s.taker || scar.sides[1] !== s.loser) {
      scar.sides = [s.taker, s.loser];
    }
    scar.fought = now;
    scar.passed = false;
    scar.held += ticks;
    // What is taken and taken back again moves nothing.
    const net = ((s.pace - s.back) * A_TICK * ticks) / CELL;
    scar.gained = scar.gained * FORGETS + (s.taker < s.loser ? net : -net);
    if (Math.abs(scar.gained) > GAINED) this.startOver(scar);
    const most = reach(s.heat);
    if (scar.worn < most) {
      scar.worn = Math.min(most, scar.worn + ticks * WEARS * (0.35 + s.heat));
    }
    if (scar.held < MARKS_AFTER) return;
    if (scar.looked > 0 && scar.held - scar.looked < wait) return;
    if (this.looks-- <= 0) return;
    scar.looked = scar.held;
    this.mark(cx, cy, s.taker, s.loser, scar);
  }

  private startOver(scar: Scar): void {
    scar.gained = 0;
    scar.worn *= FRESH;
    scar.held = Math.min(scar.held, MARKS_AFTER);
    scar.looked = Math.min(scar.looked, scar.held);
  }

  /** They still fight in a square that touches it. */
  private stillNear(scar: Scar, now: number): boolean {
    for (const step of NEXT_TO) {
      const other = this.scars.get(scar.key + step);
      if (other !== undefined && now - other.fought < QUIET) return true;
    }
    return false;
  }

  /** The square's scar, made if there is room for it. */
  private at(
    cx: number,
    cy: number,
    now: number,
    a: number,
    b: number,
  ): Scar | null {
    const key = cy * ROW + cx;
    const had = this.scars.get(key);
    if (had !== undefined) return had;
    const slot = this.free.pop() ?? (this.next < SLOTS ? this.next++ : null);
    if (slot === null) {
      this.makeRoom();
      return null;
    }
    const scar: Scar = {
      key,
      x: cx * CELL,
      y: cy * CELL,
      slot,
      sides: [a, b],
      worn: 0,
      fought: now,
      held: 0,
      looked: 0,
      gained: 0,
      passed: false,
    };
    this.scars.set(key, scar);
    this.marks.fill(0, slot * TILES, (slot + 1) * TILES);
    this.changed.add(slot);
    return scar;
  }

  private forget(scar: Scar): void {
    this.scars.delete(scar.key);
    this.free.push(scar.slot);
  }

  /** The most healed give their place. */
  private makeRoom(): void {
    const old = [...this.scars.values()].sort((a, b) => a.worn - b.worn);
    for (const scar of old.slice(0, SLOTS >> 4)) this.forget(scar);
  }

  /**
   * The marks of the line where it is now, in that square and a little around
   * it, as far as nobody fights there: always the same ones for the same
   * line. Those it has left behind in the square fill up.
   */
  private mark(cx: number, cy: number, a: number, b: number, own: Scar): void {
    const { owners, plan } = this;
    const x0 = cx * CELL - EDGE;
    const y0 = cy * CELL - EDGE;
    // Nobody's all around, so that nothing is ever looked for beyond.
    for (let y = 1; y < SPAN - 1; y++) {
      for (let x = 1; x < SPAN - 1; x++) {
        owners[y * SPAN + x] = this.ownerAt(x0 + x, y0 + y);
      }
    }
    this.measure(this.away, a, b);
    this.measure(this.near, 0, 0);
    for (const g of this.builtIn(x0, y0, SPAN)) this.keepClear(g, x0, y0);
    if (this.hasMoved(own)) this.startOver(own);
    plan.fill(0);
    this.planDust(x0, y0);
    this.planHoles(x0, y0);
    if (own.held >= DIGS_AFTER) this.planTrenches(x0, y0);

    for (let sy = cy - 1; sy <= cy + 1; sy++) {
      for (let sx = cx - 1; sx <= cx + 1; sx++) {
        this.lay(sx, sy, x0, y0, own);
      }
    }
  }

  private keepClear(g: Ground, x0: number, y0: number): void {
    const top = Math.max(0, Math.floor(g.y) - MARGIN - y0);
    const left = Math.max(0, Math.floor(g.x) - MARGIN - x0);
    const low = Math.min(SPAN, Math.ceil(g.y + g.h) + MARGIN - y0);
    const right = Math.min(SPAN, Math.ceil(g.x + g.w) + MARGIN - x0);
    for (let y = top; y < low; y++) {
      for (let x = left; x < right; x++) {
        this.away[y * SPAN + x] = 0;
        this.near[y * SPAN + x] = 0;
      }
    }
  }

  /** The line isn't where it was when its square was last marked. */
  private hasMoved(own: Scar): boolean {
    let had = 0;
    let left = 0;
    for (let i = 0; i < TILES; i++) {
      const b = this.marks[own.slot * TILES + i];
      if (b === 0 || rankOf(b) > 9) continue;
      had++;
      const at = (EDGE + Math.floor(i / CELL)) * SPAN + EDGE + (i % CELL);
      if (this.near[at] === 0) left++;
    }
    return had > 4 && left > had * MOVED;
  }

  /** The part of the plan that falls in the square (sx, sy). */
  private lay(sx: number, sy: number, x0: number, y0: number, own: Scar) {
    const { near, plan } = this;
    let scar = this.scars.get(sy * ROW + sx) ?? null;
    const mine = scar === own;
    // It has a line of its own that it follows better.
    if (scar !== null && !mine && scar.looked > 0) {
      if (own.fought - scar.fought < EVERY * 4) return;
    }
    let marked = false;
    for (let i = 0; i < TILES; i++) {
      const x = i % CELL;
      const y = Math.floor(i / CELL);
      const px = sx * CELL + x - x0;
      const py = sy * CELL + y - y0;
      if (px < 2 || py < 2 || px >= SPAN - 2 || py >= SPAN - 2) continue;
      const at = py * SPAN + px;
      if (plan[at] === 0) {
        // Near another border, it may be that one's.
        if (mine && near[at] === 0) this.age(own, x, y);
        continue;
      }
      scar ??= this.at(sx, sy, own.fought, ...own.sides);
      if (scar === null) return;
      this.put(scar, x, y, plan[at]);
      marked = true;
    }
    if (mine || scar === null || !marked) return;
    scar.fought = own.fought;
    scar.passed = false;
    scar.worn = Math.max(scar.worn, own.worn * 0.8);
  }

  private put(scar: Scar, x: number, y: number, b: number): void {
    const i = scar.slot * TILES + y * CELL + x;
    if (this.marks[i] === b) return;
    this.marks[i] = b;
    this.changed.add(scar.slot);
  }

  private age(scar: Scar, x: number, y: number): void {
    const b = this.marks[scar.slot * TILES + y * CELL + x];
    if (b === 0) return;
    const rank = rankOf(b) + OLDER;
    this.put(scar, x, y, rank > 15 ? 0 : byte(markOf(b), rank));
  }

  /** Dust, thick on the line, thin behind, here more and there less. */
  private planDust(x0: number, y0: number): void {
    const { away, plan } = this;
    dust ??= dustTable();
    for (let i = 0; i < AREA; i++) {
      const far = away[i];
      if (far === 0) continue;
      const x = (x0 + (i % SPAN)) & (DUST - 1);
      const y = (y0 + Math.floor(i / SPAN)) & (DUST - 1);
      const at = (y * DUST + x) * 2;
      const d = dust[at];
      const thick = 0.5 - far * 0.085 + dust[at + 1] * 0.3;
      if (d < thick) plan[i] = byte(Mark.Dust, 1 + (d / thick) * 9);
    }
  }

  private planHoles(x0: number, y0: number): void {
    const { away, plan } = this;
    const lastX = Math.floor((x0 + SPAN - 1) / APART);
    const lastY = Math.floor((y0 + SPAN - 1) / APART);
    for (let hy = Math.floor(y0 / APART); hy <= lastY; hy++) {
      for (let hx = Math.floor(x0 / APART); hx <= lastX; hx++) {
        const d = dice(hx, hy, 932);
        if (d > 0.62) continue;
        const x = hx * APART + Math.floor(dice(hx, hy, 933) * APART) - x0;
        const y = hy * APART + Math.floor(dice(hx, hy, 934) * APART) - y0;
        if (x < 1 || y < 1 || x > SPAN - 3 || y > SPAN - 2) continue;
        const middle = y * SPAN + x;
        const large = d < 0.2;
        const shape = large ? LARGE : SMALL;
        // Whole, or not at all.
        if (away[middle] === 0 || away[middle - SPAN - 1] === 0) continue;
        const last = middle + (shape.length - 2) * SPAN + shape[0].length - 2;
        if (away[last] === 0) continue;
        // The large ones come last.
        const rank = (large ? 6 : 2) + dice(hx, hy, 935) * 7;
        for (let i = 0; i < shape.length; i++) {
          for (let j = 0; j < shape[i].length; j++) {
            const at = middle + (i - 1) * SPAN + j - 1;
            if (shape[i][j] === Mark.None || away[at] === 0) continue;
            plan[at] = byte(shape[i][j], rank);
          }
        }
      }
    }
  }

  /** On both sides, a few tiles behind the line, in short runs forward and
   *  back, and the earth thrown up towards the enemy. */
  private planTrenches(x0: number, y0: number): void {
    const { away, plan } = this;
    for (let i = 0; i < away.length; i++) {
      const far = away[i];
      if (far < BEHIND - 1 || far > BEHIND + 1) continue;
      const wx = x0 + (i % SPAN);
      const wy = y0 + Math.floor(i / SPAN);
      const rx = Math.floor(wx / 3);
      const ry = Math.floor(wy / 3);
      const run = dice(rx, ry, 936);
      // Here and there nobody dug.
      if (run < 0.12) continue;
      const back = ((rx + ry) & 1) === (run < 0.3 ? 1 : 0) ? 1 : 0;
      const rank = 4 + run * 3 + dice(wx, wy, 937) * 1.5;
      if (far === BEHIND + back) plan[i] = byte(Mark.Trench, rank);
      else if (far === BEHIND + back - 1 && dice(wx, wy, 938) < 0.7) {
        plan[i] = byte(Mark.Bank, rank + 1);
      }
    }
  }

  /** Into `far`: how many tiles each one is from the land of the other of
   *  the two (0, 0: from anybody else's), 1 right on the line, 0 beyond BAND. */
  private measure(far: Uint8Array, a: number, b: number): void {
    const { owners, queue } = this;
    far.fill(0);
    let end = 0;
    for (let i = SPAN; i < AREA - SPAN; i++) {
      const o = owners[i];
      if (o === 0) continue;
      let faces = false;
      if (a === 0) {
        for (let k = 0; k < 4 && !faces; k++) {
          const n = owners[i + AROUND[k]];
          faces = n !== 0 && n !== o;
        }
      } else if (o === a || o === b) {
        const other = o === a ? b : a;
        for (let k = 0; k < 4 && !faces; k++) {
          faces = owners[i + AROUND[k]] === other;
        }
      }
      if (!faces) continue;
      far[i] = 1;
      queue[end++] = i;
    }
    for (let next = 0; next < end; next++) {
      const i = queue[next];
      const n = far[i] + 1;
      if (n > BAND) return;
      for (let k = 0; k < 8; k++) {
        const j = i + AROUND[k];
        if (far[j] !== 0 || owners[j] !== owners[i]) continue;
        far[j] = n;
        queue[end++] = j;
      }
    }
  }
}
