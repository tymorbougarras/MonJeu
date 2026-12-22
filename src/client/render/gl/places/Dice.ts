/** Chance that never changes: the same place always gives the same number. */

/** 0..1 from up to three whole numbers. */
export function dice(a: number, b = 0, c = 0): number {
  let h =
    Math.imul(a | 0, 374761393) ^
    Math.imul((b | 0) + 0x1f35, 668265263) ^
    Math.imul((c | 0) + 0x5bd1, 1103515245);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** 0..1, changing slowly from one whole number to the next. */
export function smooth(x: number, y: number, die: number): number {
  const i = Math.floor(x);
  const j = Math.floor(y);
  const u = x - i;
  const v = y - j;
  const s = u * u * (3 - 2 * u);
  const t = v * v * (3 - 2 * v);
  const up = dice(i, j, die) * (1 - s) + dice(i + 1, j, die) * s;
  const down = dice(i, j + 1, die) * (1 - s) + dice(i + 1, j + 1, die) * s;
  return up * (1 - t) + down * t;
}

/** A stream of them. */
export class Dice {
  private n = 0;
  constructor(
    private readonly a: number,
    private readonly b: number,
  ) {}

  next(): number {
    return dice(this.a, this.b, this.n++);
  }
  /** lo..hi, whole, both included. */
  whole(lo: number, hi: number): number {
    return lo + Math.floor(this.next() * (hi - lo + 1));
  }
  pick<T>(of: readonly T[]): T {
    return of[Math.floor(this.next() * of.length)];
  }
}
