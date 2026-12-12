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
    // The previous step is over: it becomes the starting point.
    this.prevA.set(this.nextA);
    this.prevB.set(this.nextB);
    for (let i = 0; i < cells.length; i++) {
      const c = cells[i];
      const o = owners[i];
      const v = values[i];
      if (c < 0 || c >= this.ownerA.length) continue;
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
    const t = this.texelData;
    for (let c = 0; c < this.ownerA.length; c++) {
      if (this.prevA[c] === 0 && this.nextA[c] === 0) this.ownerA[c] = 0;
      if (this.prevB[c] === 0 && this.nextB[c] === 0) this.ownerB[c] = 0;
      const k = c * 4;
      t[k] = this.ownerA[c];
      t[k + 1] = (this.prevA[c] << 8) | this.nextA[c];
      t[k + 2] = this.ownerB[c];
      t[k + 3] = (this.prevB[c] << 8) | this.nextB[c];
    }
    this.stepTick = tick;
    this.stepTicks = Math.max(1, stepTicks);
    this.version++;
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
