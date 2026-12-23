/**
 * ArmyPlaces — what the drawing of the armies is told, whoever works it out:
 * for each cell of the map and each army in it (two at the most), how many
 * soldiers stand there, how many walk through it and which way. Nothing else
 * of the game comes in, and every soldier drawn stands for as many troops as
 * the next, in every country.
 *
 * An amount is a share of FULL_CELL, a cell with a soldier on every pixel. It
 * goes from what it was at the last step to what it is now as the ticks go by,
 * so a paused game stands still.
 */

/** The amount of soldiers that fills a whole cell. */
export const FULL_CELL = 255;
/** Tiles a tick at the most, for troops on the move. */
export const FASTEST = 4;

/** What an army has in a cell, from one step to the next. */
export interface ArmyInCell {
  cell: number;
  /** smallID */
  owner: number;
  /** 0..FULL_CELL */
  rest: number;
  march: number;
  /** The way of those that walk, tiles a tick. */
  vx: number;
  vy: number;
}

/** A place where two armies fight, for the drawing. */
export interface Clash {
  /** Where the line is, tiles. */
  x: number;
  y: number;
  /** The way from one army to the other (any length). */
  dx: number;
  dy: number;
  /** 0..1: how hard they fight. */
  heat: number;
  /** -1..1: whom it goes well for: 1 for the army behind (dx, dy). */
  edge: number;
}

export class ArmyPlaces {
  readonly cw: number;
  readonly ch: number;
  /**
   * Two texels a cell, as the graphics card reads them (RGBA16UI):
   * who and how many stand, [owner A, before << 8 | now, owner B, ...], and
   * how many walk, [before << 8 | now, way, ...] with way = angle << 8 | pace.
   */
  readonly standing: Uint16Array;
  readonly walking: Uint16Array;
  /** Bumped whenever they change. */
  version = 0;
  clashes: readonly Clash[] = [];
  clashVersion = 0;

  private used = new Set<number>();
  private stepTick = -1;
  private stepTicks = 1;
  private lastTick = -1;
  private lastTickAt = 0;
  private tickMs = 100;

  constructor(
    mapW: number,
    mapH: number,
    readonly cell: number,
  ) {
    this.cw = Math.ceil(mapW / cell);
    this.ch = Math.ceil(mapH / cell);
    this.standing = new Uint16Array(this.cw * this.ch * 4);
    this.walking = new Uint16Array(this.cw * this.ch * 4);
  }

  /**
   * A step of the troops, over the next `stepTicks` ticks. `armies`: all that
   * is not empty.
   */
  step(tick: number, stepTicks: number, armies: Iterable<ArmyInCell>): void {
    const { standing: st, walking: wk } = this;
    for (const c of this.used) {
      for (const k of [c * 4, c * 4 + 2]) {
        st[k + 1] = (st[k + 1] & 255) << 8;
        wk[k] = (wk[k] & 255) << 8;
        if (st[k + 1] === 0 && wk[k] === 0) st[k] = 0;
      }
      if (st[c * 4] === 0 && st[c * 4 + 2] === 0) this.used.delete(c);
    }
    for (const a of armies) {
      const k = this.slot(a);
      if (k < 0) continue;
      this.used.add(a.cell);
      st[k + 1] |= byte(a.rest);
      wk[k] |= byte(a.march);
      const pace = Math.hypot(a.vx, a.vy);
      if (a.march > 0 && pace > 0) {
        const angle = Math.atan2(a.vy, a.vx) / (2 * Math.PI);
        wk[k + 1] =
          (Math.floor((angle - Math.floor(angle)) * 256) << 8) |
          byte((pace / FASTEST) * 255);
      }
    }
    this.stepTick = tick;
    this.stepTicks = Math.max(1, stepTicks);
    this.version++;
  }

  setClashes(clashes: readonly Clash[]): void {
    this.clashes = clashes;
    this.clashVersion++;
  }

  /** Where that army goes in its cell: its own place, a free one, or that of
   *  a smaller one. -1: nowhere, it is the smallest of three. */
  private slot(a: ArmyInCell): number {
    const { standing: st, walking: wk } = this;
    const k = a.cell * 4;
    if (k < 0 || k >= st.length || !(a.rest + a.march > 0)) return -1;
    let least = -1;
    let leastMen = Infinity;
    for (const at of [k, k + 2]) {
      if (st[at] === a.owner) return at;
      const men = st[at] === 0 ? -1 : (st[at + 1] & 255) + (wk[at] & 255);
      if (men < leastMen) {
        least = at;
        leastMen = men;
      }
    }
    if (leastMen >= a.rest + a.march) return -1;
    st[least] = a.owner;
    st[least + 1] = wk[least] = wk[least + 1] = 0;
    return least;
  }

  /** How many soldiers those cells call for, in whole cells full of them. */
  amount(x0: number, y0: number, w: number, h: number): number {
    let sum = 0;
    for (let y = y0; y < y0 + h; y++) {
      const end = (y * this.cw + x0 + w) * 4;
      for (let k = (y * this.cw + x0) * 4; k < end; k += 2) {
        sum += (this.standing[k + 1] & 255) + (this.walking[k] & 255);
      }
    }
    return sum / FULL_CELL;
  }

  /** A game tick arrived (never while paused). */
  onTick(tick: number, nowMs: number): void {
    if (tick === this.lastTick) return;
    if (this.lastTick >= 0 && tick === this.lastTick + 1) {
      const dt = nowMs - this.lastTickAt;
      if (dt > 0 && dt < 1000) this.tickMs = this.tickMs * 0.8 + dt * 0.2;
    }
    this.lastTick = tick;
    this.lastTickAt = nowMs;
  }

  /** Game ticks, with the way into the next one. It stops there: a paused
   *  game stands still. */
  clock(nowMs: number): number {
    const part = (nowMs - this.lastTickAt) / this.tickMs;
    return Math.max(0, this.lastTick) + Math.min(1, Math.max(0, part));
  }

  /** How far (0..1) the drawing is from the step before to this one. */
  alpha(nowMs: number): number {
    if (this.stepTick < 0) return 1;
    const a = (this.clock(nowMs) - this.stepTick) / this.stepTicks;
    return Math.min(1, Math.max(0, a));
  }
}

function byte(v: number): number {
  return Math.min(255, Math.max(0, Math.round(v)));
}
