/**
 * ArmyMarch — SovNation key G, client side: the companies of soldiers seen
 * walking to the cursor, forming up in ranks around it, and leaving together
 * for the spot G is let go over. The engine only knows how many troops stand
 * in each cell (ArmyField); these few files of men walk where it says they
 * walk, at the pace it says, so that a mass on the move reads as an army.
 *
 * Everything is in tiles and in game ticks: a paused game stands still.
 */

/** Files and ranks of a company. */
export const FILES = 2;
export const RANKS = 4;
export const SOLDIERS = FILES * RANKS;

/** A soldier is this wide (tiles), and never under MAN_PX (CSS px). */
const MAN_TILES = 0.5;
const MAN_PX = 3;
/** From one soldier to the next, in soldiers. */
export const PITCH = 2;
/** From one company in the ranks to the next, in soldiers. */
const SLOT_X = FILES * PITCH + 2;
const SLOT_Y = RANKS * PITCH + 2;

/** Most companies walking, and standing in ranks, at once. */
const MARCH_MAX = 220;
const RANKS_MAX = 64;
/** Screen (CSS px²) of land with troops on the move for each company on it. */
const PX_PER_COMPANY = 550;
/** Ticks a company takes to fall in, one man after the other, and out. */
const FALL_IN = 4;
const FALL_OUT = 9;
/** Ticks without a way to go before it falls out, G held or let go. */
const WAIT_HELD = 300;
const WAIT_LOOSE = 12;
/** Tiles a tick they walk to their place in the ranks, at least. */
const DRESS_PACE = 0.9;
/** How much of their overlap two companies give up each tick. */
const ELBOW = 0.4;

/** Troops on the move in a cell: heading (unit), tiles a tick, strength. */
export interface March {
  x: number;
  y: number;
  v: number;
  s: number;
}

/** Where the companies form up, in tiles, and how full it gets. */
export interface Ranks {
  x: number;
  y: number;
  /** The share (0..1) of the army G holds; 0: they form up nowhere. */
  share: number;
  /** Whether a company may stand there: my own land. */
  mine(x: number, y: number): boolean;
}

interface Company {
  x: number;
  y: number;
  /** Which way it faces. */
  hx: number;
  hy: number;
  /** How many of its men are there (0..1), and whether they fall out. */
  men: number;
  out: boolean;
  /** Its place in the ranks, -1 on the road. */
  slot: number;
  /** Ticks it has had nowhere to go. */
  idle: number;
  /** Tiles walked: the step. */
  walked: number;
  /** Tiles a tick it walked on its last road. */
  pace: number;
  /** Someone stands right ahead: it waits behind. */
  waits: boolean;
  /** A little faster or slower than the others. */
  gait: number;
}

/** Places in the ranks, from the middle out, in soldiers. */
const SLOTS: readonly (readonly [number, number])[] = (() => {
  const out: [number, number][] = [];
  for (let j = -9; j <= 9; j++) {
    for (let i = -14; i <= 14; i++) out.push([i * SLOT_X, j * SLOT_Y]);
  }
  const far = ([x, y]: [number, number]) => x * x + y * y;
  return out.sort((a, b) => far(a) - far(b) || a[1] - b[1] || a[0] - b[0]);
})();

export class ArmyMarch {
  private companies: Company[] = [];
  private owed = 0;
  private side = MAN_TILES;
  /** x, y, facing x, facing y, men, tiles walked: per company. */
  readonly data = new Float32Array((MARCH_MAX + RANKS_MAX) * 6);

  constructor(
    private readonly cw: number,
    private readonly cell: number,
    private readonly random: () => number = Math.random,
  ) {}

  get count(): number {
    return this.companies.length;
  }

  /** Side of a soldier, in tiles, at the last zoom. */
  get man(): number {
    return this.side;
  }

  /**
   * Walks everyone on by `ticks`. `roads`: the cells with troops on the move;
   * `ranks`: where those G holds gather; `held`: whether G is held; `zoom`:
   * screen px in a tile; `dpr`: screen px in a CSS one.
   */
  advance(
    ticks: number,
    roads: ReadonlyMap<number, March>,
    ranks: Ranks,
    held: boolean,
    zoom: number,
    dpr = 1,
  ): void {
    // Whole screen pixels, so that every man is the same size.
    this.side =
      Math.max(Math.round(MAN_PX * dpr), Math.round(MAN_TILES * zoom)) / zoom;
    if (ticks <= 0) return;
    if (roads.size === 0 && this.companies.length === 0) return;
    this.lay(ranks);
    for (const c of this.companies) {
      if (c.slot >= 0 && !this.free.delete(c.slot)) c.slot = -1;
    }
    for (const c of this.companies) this.walk(c, ticks, roads, ranks, held);
    this.companies = this.companies.filter((c) => !c.out || c.men > 0);
    this.spread(ticks);
    this.muster(ticks, roads, zoom / dpr);
    this.fill();
  }

  /** The places in the ranks nobody has yet, from the middle out. */
  private free = new Set<number>();
  /** How far out they go (tiles). */
  private reach = 0;

  private lay(ranks: Ranks): void {
    this.free.clear();
    this.reach = 0;
    if (!(ranks.share > 0)) return;
    const wanted = Math.ceil(RANKS_MAX * Math.min(1, ranks.share));
    for (let n = 0; n < SLOTS.length && this.free.size < wanted; n++) {
      const x = SLOTS[n][0] * this.side;
      const y = SLOTS[n][1] * this.side;
      if (!ranks.mine(ranks.x + x, ranks.y + y)) continue;
      this.free.add(n);
      this.reach = Math.hypot(x, y);
    }
  }

  private walk(
    c: Company,
    ticks: number,
    roads: ReadonlyMap<number, March>,
    ranks: Ranks,
    held: boolean,
  ): void {
    c.men = c.out
      ? Math.max(0, c.men - ticks / FALL_OUT)
      : Math.min(1, c.men + ticks / FALL_IN);
    const road = roads.get(this.cellAt(c.x, c.y));
    const off = Math.hypot(ranks.x - c.x, ranks.y - c.y);
    const near = this.reach + this.side * SLOT_Y;
    if (c.slot < 0 && ranks.share > 0 && !c.out && off < near) {
      // The ranks are full: it melts into them.
      c.out = this.free.size === 0;
      for (const n of this.free) {
        this.free.delete(n);
        c.slot = n;
        break;
      }
    }
    if (c.slot >= 0) {
      const [sx, sy] = SLOTS[c.slot];
      const dx = ranks.x + sx * this.side - c.x;
      const dy = ranks.y + sy * this.side - c.y;
      const d = Math.hypot(dx, dy);
      if (d > near * 2 && road !== undefined) {
        // The cursor went far: they take the road there.
        c.slot = -1;
      } else {
        const v = Math.max(DRESS_PACE, d * 0.12) * ticks;
        if (d > this.side) {
          this.turn(c, dx / d, dy / d, ticks);
          this.step(c, dx / d, dy / d, Math.min(d, v));
        } else {
          this.turn(c, 0, -1, ticks);
        }
        c.idle = 0;
        return;
      }
    }
    if (road !== undefined && road.s > 0.05) {
      this.turn(c, road.x, road.y, ticks);
      c.pace = road.v * c.gait;
      if (!c.waits) this.step(c, c.hx, c.hy, c.pace * ticks);
      c.idle = 0;
      return;
    }
    c.idle += ticks;
    // Let go, the last ones follow the others through.
    if (!held) this.step(c, c.hx, c.hy, c.pace * ticks);
    if (c.idle > (held ? WAIT_HELD : WAIT_LOOSE)) c.out = true;
  }

  /**
   * Companies on the road don't walk over one another: they make room, and
   * stop behind those that got where they were going.
   */
  private spread(ticks: number): void {
    const all = this.companies;
    const room = this.side * SLOT_X * 1.25;
    const k = Math.min(0.5, ELBOW * ticks);
    const stood = all.map((c) => c.waits || c.idle > 0);
    for (const c of all) c.waits = false;
    for (let i = 0; i < all.length; i++) {
      const a = all[i];
      if (a.slot >= 0) continue;
      for (let j = 0; j < i; j++) {
        const b = all[j];
        if (b.slot >= 0) continue;
        const dx = a.x - b.x;
        const dy = a.y - b.y;
        if (Math.abs(dx) >= room || Math.abs(dy) >= room) continue;
        const d = Math.hypot(dx, dy);
        if (d >= room) continue;
        // (dx, dy) goes from b to a.
        if (stood[i] && dx * b.hx + dy * b.hy > d * 0.5) b.waits = true;
        if (stood[j] && dx * a.hx + dy * a.hy < d * -0.5) a.waits = true;
        // On the very same spot: side by side.
        const x = d > 0.01 ? dx / d : -a.hy;
        const y = d > 0.01 ? dy / d : a.hx;
        const push = ((room - d) / 2) * k;
        a.x += x * push;
        a.y += y * push;
        b.x -= x * push;
        b.y -= y * push;
      }
    }
  }

  private turn(c: Company, x: number, y: number, ticks: number): void {
    const k = Math.min(1, 0.35 * ticks);
    const hx = c.hx + (x - c.hx) * k;
    const hy = c.hy + (y - c.hy) * k;
    const long = Math.hypot(hx, hy);
    if (long < 0.05) {
      // Right about turn.
      c.hx = x;
      c.hy = y;
      return;
    }
    c.hx = hx / long;
    c.hy = hy / long;
  }

  private step(c: Company, x: number, y: number, far: number): void {
    c.x += x * far;
    c.y += y * far;
    c.walked += far;
  }

  private cellAt(x: number, y: number): number {
    return Math.floor(y / this.cell) * this.cw + Math.floor(x / this.cell);
  }

  /** New companies fall in where troops set off, denser ones first. */
  private muster(
    ticks: number,
    roads: ReadonlyMap<number, March>,
    zoom: number,
  ): void {
    let weight = 0;
    for (const m of roads.values()) weight += m.s;
    if (!(weight > 0)) {
      this.owed = 0;
      return;
    }
    const px = weight * this.cell * this.cell * zoom * zoom;
    const wanted = Math.min(MARCH_MAX, Math.max(3, px / PX_PER_COMPANY));
    let walking = 0;
    for (const c of this.companies) if (c.slot < 0 && !c.out) walking++;
    this.owed = Math.min(
      12,
      this.owed + Math.max(0, wanted - walking) * Math.min(1, 0.3 * ticks),
    );
    while (this.owed >= 1 && this.count < MARCH_MAX + RANKS_MAX) {
      this.owed--;
      let at = this.random() * weight;
      for (const [cell, m] of roads) {
        at -= m.s;
        if (at > 0) continue;
        this.companies.push({
          x: ((cell % this.cw) + this.random()) * this.cell,
          y: (Math.floor(cell / this.cw) + this.random()) * this.cell,
          hx: m.x,
          hy: m.y,
          men: 0,
          out: false,
          slot: -1,
          idle: 0,
          walked: this.random() * 4,
          pace: 0,
          waits: false,
          gait: 0.85 + 0.3 * this.random(),
        });
        break;
      }
    }
  }

  private fill(): void {
    let i = 0;
    for (const c of this.companies) {
      this.data[i++] = c.x;
      this.data[i++] = c.y;
      this.data[i++] = c.hx;
      this.data[i++] = c.hy;
      this.data[i++] = c.men;
      this.data[i++] = c.walked;
    }
  }
}
