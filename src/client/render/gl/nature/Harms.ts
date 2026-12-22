/**
 * Harms — where trees burn, by squares of 2 by 2 tiles: a bomb, or a fire that
 * runs. What a front and a conquest break is not kept here: the houses' own
 * count knows it (places/Ravages.ts).
 */

/** Side of a square, tiles. */
export const BURN = 2;

export interface Burn {
  /** Seconds of the game. */
  at: number;
  /** 1: hardly a tree is left standing green; over 1: nothing is left. */
  hard: number;
  /** Where the blast threw them, by eighths of a turn; -1: it was a fire. */
  thrown: number;
}

/** Seconds from the first flame to the last young tree. */
export const HEALED = 1200;

export class Harms {
  private readonly squares = new Map<number, Burn>();
  private readonly wide: number;

  constructor(
    private readonly mapW: number,
    private readonly mapH: number,
    /** What is not the same any more, in tiles. */
    private readonly told: (x: number, y: number, w: number, h: number) => void,
  ) {
    this.wide = Math.ceil(mapW / BURN);
  }

  get empty(): boolean {
    return this.squares.size === 0;
  }

  clear(): void {
    this.squares.clear();
  }

  at(x: number, y: number): Burn | undefined {
    return this.squares.get(this.key(x, y));
  }

  private key(x: number, y: number): number {
    return Math.floor(y / BURN) * this.wide + Math.floor(x / BURN);
  }

  private hit(key: number, burn: Burn): void {
    const was = this.squares.get(key);
    // A fire can't take what burnt a moment ago, unless it is worse.
    if (was && burn.at - was.at < 240 && was.hard >= burn.hard) return;
    this.squares.set(key, burn);
  }

  /** Fire goes through a round of so many tiles. */
  burn(x: number, y: number, radius: number, at: number, hard = 0.9): void {
    this.round(x, y, radius, (key, near) => {
      this.hit(key, { at, hard: hard * Math.min(1, 0.55 + near), thrown: -1 });
    });
  }

  /** Something blew up: nothing in the middle, trees thrown down around it,
   *  and fire where it ends. */
  blast(x: number, y: number, radius: number, at: number): void {
    this.round(x, y, radius, (key, near, dx, dy) => {
      const turn = Math.atan2(-dy, dx) / (Math.PI * 2);
      this.hit(key, {
        // The fire takes a while to get there.
        at: at + (1 - near) * Math.min(5, radius * 0.14),
        hard: near > 0.62 ? 1.3 : near > 0.12 ? 1 : 0.6,
        thrown: near > 0.3 ? Math.round((turn + 1) * 8) % 8 : -1,
      });
    });
  }

  /** What bombs have done to a list of tiles. */
  blasted(tiles: readonly number[], at: number): void {
    if (tiles.length === 0) return;
    let [sx, sy] = [0, 0];
    for (const t of tiles) {
      sx += t % this.mapW;
      sy += Math.floor(t / this.mapW);
    }
    const [x, y] = [sx / tiles.length, sy / tiles.length];
    this.blast(x, y, Math.sqrt(tiles.length / Math.PI) * 1.12, at);
  }

  private round(
    x: number,
    y: number,
    radius: number,
    each: (key: number, near: number, dx: number, dy: number) => void,
  ): void {
    const r = Math.max(radius, BURN / 2);
    const from = (v: number) => Math.max(0, Math.floor((v - r) / BURN));
    const to = (v: number, end: number) =>
      Math.min(Math.ceil(end / BURN) - 1, Math.floor((v + r) / BURN));
    for (let j = from(y); j <= to(y, this.mapH); j++) {
      for (let i = from(x); i <= to(x, this.mapW); i++) {
        const dx = (i + 0.5) * BURN - x;
        const dy = (j + 0.5) * BURN - y;
        const near = 1 - Math.hypot(dx, dy) / (r + BURN / 2);
        if (near > 0) each(j * this.wide + i, near, dx, dy);
      }
    }
    this.told(x - r, y - r, 2 * r, 2 * r);
  }

  /** Takes up a save: what is black there, and since when. */
  restore(
    mask: Uint8Array,
    now: number,
    since: (x: number, y: number) => number,
  ): void {
    for (let y = 0; y < this.mapH; y += BURN) {
      for (let x = 0; x < this.mapW; x += BURN) {
        if (mask[y * this.mapW + x] === 0) continue;
        const ago = since(x, y);
        if (ago > HEALED) continue;
        this.squares.set(this.key(x, y), {
          at: now - ago,
          hard: 1,
          thrown: -1,
        });
      }
    }
    this.told(0, 0, this.mapW, this.mapH);
  }

  /** Forgets what has healed. */
  sweep(now: number): void {
    for (const [key, { at }] of this.squares) {
      if (now - at > HEALED * 1.3) this.squares.delete(key);
    }
  }
}
