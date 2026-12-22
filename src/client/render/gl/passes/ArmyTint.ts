/**
 * ArmyTint — SovNation living army, client side: what the engine's troop
 * field (ArmyField) says about each cell, kept as a small texture the
 * ArmyTintPass reads. Each cell holds up to two owners (a border cell is
 * shared), each with the darkness it had at the previous field step and
 * the one it has now; the pass blends them with `alpha()`, which follows
 * game ticks only, so a paused game stands still.
 *
 * Texel (RGBA16UI): R = owner A, G = prevA << 8 | nextA,
 *                   B = owner B, A = prevB << 8 | nextB.
 */
export class ArmyTintState {
  readonly cw: number;
  readonly ch: number;
  private ownerA: Uint16Array;
  private ownerB: Uint16Array;
  private prevA: Uint8Array;
  private nextA: Uint8Array;
  private prevB: Uint8Array;
  private nextB: Uint8Array;
  private texelData: Uint16Array;
  /** Bumped whenever the texels change. */
  version = 0;
  /** My smallID (0: none): my army reads stronger than the others'. */
  mine = 0;
  /** G held: my army lights up (eased in and out, see focus()). */
  private focusOn = false;
  private focusFrom = 0;
  private focusAt = 0;

  /**
   * Key G moves my army every tick, not every field step: meanwhile my
   * cells blend on a clock of their own (mineAlpha).
   */
  private fast = false;
  private fastTick = -1;
  /** My cells that changed at the last tick of a G. */
  private fastCells = new Set<number>();
  /**
   * Where my troops on the move head, per cell, for the running pixels:
   * eased from tick to tick, so the current swells and dies down.
   */
  private flow = new Map<number, Flow>();
  private flowTick = -1;
  /** RGBA8: R, G the direction (128 = none), B how many run. */
  private flowData: Uint8Array | null = null;
  /** Bumped whenever the flow changes. */
  flowVersion = 0;
  /** Cells to send again, when not all of them (applyPull). */
  private dirty: Rect | null = null;
  /** Every cell is to be sent again. */
  private dirtyAll = true;
  private flowDirty: Rect | null = null;
  private impacts: Impact[] = [];
  /** The pool of troops under the cursor (tiles), eased (see pool()). */
  private poolNow = { x: 0, y: 0, r: 0, s: 0 };
  private poolTo = { x: 0, y: 0, r: 0, s: 0 };
  private poolAt = 0;

  private stepTick = -1;
  private stepTicks = 5;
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
    const n = this.cw * this.ch;
    this.ownerA = new Uint16Array(n);
    this.ownerB = new Uint16Array(n);
    this.prevA = new Uint8Array(n);
    this.nextA = new Uint8Array(n);
    this.prevB = new Uint8Array(n);
    this.nextB = new Uint8Array(n);
    this.texelData = new Uint16Array(n * 4);
  }

  /** A field step: the darkness of the (owner, cell) pairs that changed. */
  applyStep(
    tick: number,
    stepTicks: number,
    owners: readonly number[],
    cells: readonly number[],
    values: readonly number[],
  ): void {
    // The previous step is over: it becomes the starting point. (My cells
    // that a G moves run on their own clock: they keep theirs.)
    const kept: number[] = [];
    if (this.fast) {
      for (const c of this.fastCells) {
        kept.push(
          c,
          this.ownerA[c] === this.mine ? this.prevA[c] : this.prevB[c],
        );
      }
    }
    this.prevA.set(this.nextA);
    this.prevB.set(this.nextB);
    for (let i = 0; i < kept.length; i += 2) {
      const c = kept[i];
      if (this.ownerA[c] === this.mine) this.prevA[c] = kept[i + 1];
      else if (this.ownerB[c] === this.mine) this.prevB[c] = kept[i + 1];
    }
    for (let i = 0; i < cells.length; i++) {
      this.put(cells[i], owners[i], values[i]);
    }
    for (let c = 0; c < this.ownerA.length; c++) this.texel(c);
    this.dirtyAll = true;
    this.stepTick = tick;
    this.stepTicks = Math.max(1, stepTicks);
    this.version++;
  }

  /** How dark (0..255) `owner`'s army is around a tile: the darkest of its
   *  cell and the four next to it. */
  darknessAround(owner: number, x: number, y: number): number {
    const cx = (x / this.cell) | 0;
    const cy = (y / this.cell) | 0;
    let most = 0;
    for (const [dx, dy] of AROUND) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= this.cw || ny >= this.ch) continue;
      const c = ny * this.cw + nx;
      if (this.ownerA[c] === owner) most = Math.max(most, this.nextA[c]);
      else if (this.ownerB[c] === owner) most = Math.max(most, this.nextB[c]);
    }
    return most;
  }

  /** Sets what `o` has in cell `c`, in its slot or a free one. */
  private put(c: number, o: number, v: number): void {
    if (c < 0 || c >= this.ownerA.length) return;
    if (this.ownerA[c] === o) {
      this.nextA[c] = v;
    } else if (this.ownerB[c] === o) {
      this.nextB[c] = v;
    } else if (v > 0) {
      const freeA = this.prevA[c] === 0 && this.nextA[c] === 0;
      const freeB = this.prevB[c] === 0 && this.nextB[c] === 0;
      if (freeA || (!freeB && this.nextA[c] <= this.nextB[c])) {
        this.ownerA[c] = o;
        this.prevA[c] = 0;
        this.nextA[c] = v;
      } else {
        this.ownerB[c] = o;
        this.prevB[c] = 0;
        this.nextB[c] = v;
      }
    }
  }

  private texel(c: number): void {
    if (this.prevA[c] === 0 && this.nextA[c] === 0) this.ownerA[c] = 0;
    if (this.prevB[c] === 0 && this.nextB[c] === 0) this.ownerB[c] = 0;
    const t = this.texelData;
    const k = c * 4;
    t[k] = this.ownerA[c];
    t[k + 1] = (this.prevA[c] << 8) | this.nextA[c];
    t[k + 2] = this.ownerB[c];
    t[k + 3] = (this.prevB[c] << 8) | this.nextB[c];
  }

  /**
   * A tick of the troops a G moves (the engine's ArmyPullUpdate): what
   * changed in `owner`'s army, and where its troops head ([cell, dx, dy,
   * density] each).
   */
  applyPull(
    tick: number,
    owner: number,
    cells: readonly number[],
    values: readonly number[],
    flow: readonly number[],
    done: boolean,
    nowMs: number,
  ): void {
    if (owner !== this.mine || owner === 0) {
      // Somebody else's: it joins the field step under way.
      for (let i = 0; i < cells.length; i++) {
        this.put(cells[i], owner, values[i]);
        this.touch(cells[i]);
      }
      this.version++;
      return;
    }
    const settle = (c: number, a: number) => {
      if (this.ownerA[c] === owner) {
        const p = this.prevA[c];
        this.prevA[c] = Math.round(p + (this.nextA[c] - p) * a);
      } else if (this.ownerB[c] === owner) {
        const p = this.prevB[c];
        this.prevB[c] = Math.round(p + (this.nextB[c] - p) * a);
      }
      this.touch(c);
    };
    if (!this.fast) {
      // My cells leave the field step where the screen shows them.
      const a = this.alpha(nowMs);
      for (let c = 0; c < this.ownerA.length; c++) {
        if (this.ownerA[c] !== owner && this.ownerB[c] !== owner) continue;
        settle(c, a);
        this.fastCells.add(c);
      }
      this.fast = true;
    } else {
      for (const c of this.fastCells) settle(c, 1);
      this.fastCells.clear();
    }
    for (let i = 0; i < cells.length; i++) {
      const c = cells[i];
      this.put(c, owner, values[i]);
      this.fastCells.add(c);
      this.touch(c);
    }
    this.fastTick = tick;
    this.version++;
    this.easeFlow(tick, flow);
    if (done) {
      for (const c of this.fastCells) settle(c, 1);
      this.fastCells.clear();
      this.fast = false;
      this.version++;
    }
  }

  private touch(c: number): void {
    if (c < 0 || c >= this.ownerA.length) return;
    this.texel(c);
    this.dirty = grow(this.dirty, c, this.cw);
  }

  /** Moves the current toward `flow` by one tick. */
  private easeFlow(tick: number, flow: readonly number[]): void {
    this.flowTick = tick;
    if (flow.length === 0 && this.flow.size === 0) return;
    const now = new Set<number>();
    for (let i = 0; i + 3 < flow.length; i += 4) {
      const c = flow[i];
      const long = Math.hypot(flow[i + 1], flow[i + 2]) || 1;
      const x = flow[i + 1] / long;
      const y = flow[i + 2] / long;
      // A thin column still shows: it is what moves that must be seen. Let
      // go, they all dash.
      const s =
        this.poolTo.s === 0
          ? 1
          : Math.min(1, 0.45 + Math.sqrt(flow[i + 3] / 64) * 0.4);
      now.add(c);
      const f = this.flow.get(c);
      if (f === undefined) {
        this.flow.set(c, { x, y, s: s * FLOW_IN });
      } else {
        f.x += (x - f.x) * 0.5;
        f.y += (y - f.y) * 0.5;
        f.s += (s - f.s) * FLOW_IN;
      }
      this.flowCell(c);
    }
    for (const [c, f] of this.flow) {
      if (now.has(c)) continue;
      f.s *= FLOW_OUT;
      if (f.s < 0.03) {
        this.flow.delete(c);
        f.s = 0;
      }
      this.flowCell(c, f);
    }
    this.flowVersion++;
  }

  private flowCell(c: number, f = this.flow.get(c)!): void {
    this.flowData ??= new Uint8Array(this.cw * this.ch * 4).fill(128);
    const d = this.flowData;
    d[c * 4] = Math.round(128 + 127 * f.x);
    d[c * 4 + 1] = Math.round(128 + 127 * f.y);
    d[c * 4 + 2] = Math.round(255 * f.s);
    this.flowDirty = grow(this.flowDirty, c, this.cw);
  }

  /** Troops landed at (x, y), in tiles: a ring runs out from there. */
  addImpact(x: number, y: number, troops: number, nowMs: number): void {
    this.impacts.push({
      x,
      y,
      at: nowMs,
      reach: 10 + 5 * Math.log10(1 + troops),
    });
    if (this.impacts.length > IMPACT_MAX) this.impacts.shift();
  }

  /** The rings running now: x, y, radius (tiles) and strength each. */
  rings(nowMs: number, tilesAtLeast: number): number[] {
    this.impacts = this.impacts.filter((i) => nowMs - i.at < IMPACT_MS);
    const out: number[] = [];
    for (const i of this.impacts) {
      const t = (nowMs - i.at) / IMPACT_MS;
      const e = 1 - (1 - t) * (1 - t);
      out.push(i.x, i.y, Math.max(i.reach, tilesAtLeast) * e, 1 - t);
    }
    return out;
  }

  /** Where the troops G holds gather: middle and radius, in tiles. */
  setPool(x: number, y: number, radius: number): void {
    const p = this.poolTo;
    if (radius > 0) {
      // From nothing, it opens on the spot.
      if (this.poolNow.s < 0.02) Object.assign(this.poolNow, { x, y, r: 0 });
      Object.assign(p, { x, y, r: radius, s: 1 });
    } else p.s = 0;
  }

  /** The pool as shown now: x, y, radius (tiles), strength (0: none). */
  pool(nowMs: number): [number, number, number, number] {
    const n = this.poolNow;
    const to = this.poolTo;
    const dt = Math.min(200, Math.max(0, nowMs - this.poolAt));
    this.poolAt = nowMs;
    const near = 1 - Math.exp(-dt / POOL_MS);
    n.x += (to.x - n.x) * near;
    n.y += (to.y - n.y) * near;
    n.r += (to.r - n.r) * near;
    n.s += (to.s - n.s) * near;
    if (to.s === 0 && n.s < 0.02) n.s = 0;
    return [n.x, n.y, Math.max(1, n.r), n.s];
  }

  /** Whether any pixel runs. */
  flowing(): boolean {
    return this.flow.size > 0 || this.poolTo.s > 0 || this.poolNow.s > 0;
  }

  flowTexels(): Uint8Array {
    this.flowData ??= new Uint8Array(this.cw * this.ch * 4).fill(128);
    return this.flowData;
  }

  /** The cells to send again since the last call (null: none). */
  takeDirty(): Rect | null {
    const d = this.dirtyAll
      ? { x0: 0, y0: 0, x1: this.cw - 1, y1: this.ch - 1 }
      : this.dirty;
    this.dirtyAll = false;
    this.dirty = null;
    return d;
  }

  takeFlowDirty(): Rect | null {
    const d = this.flowDirty;
    this.flowDirty = null;
    return d;
  }

  /** Game ticks, with the way into the next one: the current's clock. */
  clock(nowMs: number): number {
    const frac = Math.min(
      1,
      Math.max(0, (nowMs - this.lastTickAt) / this.tickMs),
    );
    return Math.max(0, this.lastTick) + frac;
  }

  /** alpha(), for my own cells. */
  mineAlpha(nowMs: number): number {
    if (!this.fast) return this.alpha(nowMs);
    return Math.min(1, Math.max(0, this.clock(nowMs) - this.fastTick));
  }

  /** A game tick arrived (never while paused). */
  onTick(tick: number, nowMs: number): void {
    if (tick === this.lastTick) return;
    // The current dies down once nothing moves any more.
    if (this.flow.size > 0 && this.flowTick < tick) this.easeFlow(tick, []);
    if (this.lastTick >= 0 && tick === this.lastTick + 1) {
      const dt = nowMs - this.lastTickAt;
      if (dt > 0 && dt < 1000) this.tickMs = this.tickMs * 0.8 + dt * 0.2;
    }
    this.lastTick = tick;
    this.lastTickAt = nowMs;
  }

  /**
   * How far (0..1) the display is from the previous step to the current
   * one. It moves with game ticks, eased between two of them, and stops
   * at most one tick after the last one arrived: frozen in pause.
   */
  alpha(nowMs: number): number {
    if (this.stepTick < 0) return 1;
    const frac = Math.min(
      1,
      Math.max(0, (nowMs - this.lastTickAt) / this.tickMs),
    );
    const a = (this.lastTick + frac - this.stepTick) / this.stepTicks;
    return Math.min(1, Math.max(0, a));
  }

  /** G held down (or let go): my army lights up, eased over 160 ms. */
  setFocus(mine: number, on: boolean, nowMs: number): void {
    this.mine = mine;
    if (on === this.focusOn) return;
    this.focusFrom = this.focus(nowMs);
    this.focusOn = on;
    this.focusAt = nowMs;
  }

  /** How lit (0..1) my army is now. */
  focus(nowMs: number): number {
    const t = Math.min(1, Math.max(0, (nowMs - this.focusAt) / 160));
    const e = t * t * (3 - 2 * t);
    const to = this.focusOn ? 1 : 0;
    return this.focusFrom + (to - this.focusFrom) * e;
  }

  texels(): Uint16Array {
    return this.texelData;
  }

  /** The darkness (0..255) of `owner` in `cell` at `alpha`, for tests. */
  darkness(cell: number, owner: number, alpha: number): number {
    const mix = (p: number, n: number) => p + (n - p) * alpha;
    if (this.ownerA[cell] === owner) {
      return mix(this.prevA[cell], this.nextA[cell]);
    }
    if (this.ownerB[cell] === owner) {
      return mix(this.prevB[cell], this.nextB[cell]);
    }
    return 0;
  }
}

interface Flow {
  x: number;
  y: number;
  s: number;
}

interface Impact {
  x: number;
  y: number;
  at: number;
  /** How far its ring runs, in tiles. */
  reach: number;
}

/** Cells x0..x1, y0..y1, both ends included. */
export interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

function grow(r: Rect | null, c: number, cw: number): Rect {
  const x = c % cw;
  const y = Math.floor(c / cw);
  if (r === null) return { x0: x, y0: y, x1: x, y1: y };
  if (x < r.x0) r.x0 = x;
  if (x > r.x1) r.x1 = x;
  if (y < r.y0) r.y0 = y;
  if (y > r.y1) r.y1 = y;
  return r;
}

/** How much of the way the current goes each tick, swelling and dying. */
const FLOW_IN = 0.5;
const FLOW_OUT = 0.6;
/** A cell and the four next to it. */
const AROUND = [
  [0, 0],
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;
/** Time constant (ms) of the pool following the cursor and growing. */
const POOL_MS = 110;
/** A landing's ring: how long it runs (ms), and how many at once. */
const IMPACT_MS = 650;
export const IMPACT_MAX = 4;

/**
 * How dark (0..1 of ARMY_TINT_MAX) a normalised density (0..1) shows (the
 * shader's smoothstep): a country spread thin stays light, a packed army
 * reads dark.
 */
export function tintCurve(d: number): number {
  const x = Math.min(1, Math.max(0, (d - 0.04) / (0.7 - 0.04)));
  return x * x * (3 - 2 * x);
}

/** The darkest a country's colour gets under a packed army (40 % darker). */
export const ARMY_TINT_MAX = 0.4;
