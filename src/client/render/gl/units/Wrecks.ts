/**
 * Units on their way out: the game has forgotten them, the eye must not. A
 * ship breaks in two and goes under, a plane spins down to the ground or flies
 * on once its men have jumped, a submarine slips below the surface, a boat
 * stays on the beach it reached: each with its own picture, for the few
 * seconds it takes.
 */

export enum Ending {
  /** Broken in two, the break under water first. */
  Sinks = 0,
  /** Smaller and smaller, turning, until it meets its shadow. */
  Falls = 1,
  /** Whole, bow first. */
  Dives = 2,
  /** A great ship: thrown out of the water, it snaps as it falls back. */
  Breaks = 3,
  /** Straight on, higher and higher, then gone. */
  Leaves = 4,
  /** Where it is, then gone. */
  Stays = 5,
}

/** Share of a great ship's end at which it is blown up, and at which it falls
 *  back into the water (unit.vert.glsl). */
export const BLOWS_AT = 0.115;
export const SLAMS_AT = 0.205;

export interface Wreck {
  type: string;
  ending: Ending;
  owner: number;
  /** Tiles. */
  x: number;
  y: number;
  /** Radians, y down. */
  heading: number;
  seconds: number;
  delay?: number;
  /** For a plane, the way it still has to go, tiles. */
  way?: number;
  /** For a boat, the beach it runs up on, and how long that takes it. */
  beach?: { x: number; y: number; seconds: number };
}

/** What the unit pass needs to draw one. */
export interface WreckView {
  type: string;
  ending: Ending;
  owner: number;
  x: number;
  y: number;
  /** Radians. */
  heading: number;
  /** 0..255: how far gone it is. */
  gone: number;
}

/** Turns a falling plane makes on itself. */
const SPINS = 1.6;
const MOST = 60;

/** Where a plane is, `t` from 0 to 1 of its last way: a falling one slows
 *  down. */
export function fallen(w: Wreck, t: number): { x: number; y: number } {
  if (w.beach !== undefined) {
    const { x, y, seconds } = w.beach;
    const left = Math.max(0, 1 - (t * w.seconds) / Math.max(seconds, 1e-3));
    return { x: x + (w.x - x) * left ** 2, y: y + (w.y - y) * left ** 2 };
  }
  const slows = w.ending === Ending.Falls;
  const far = (w.way ?? 0) * (slows ? 1 - (1 - t) ** 2 : t);
  return {
    x: w.x + Math.cos(w.heading) * far,
    y: w.y + Math.sin(w.heading) * far,
  };
}

export class Wrecks {
  private live: { wreck: Wreck; born: number; side: number }[] = [];
  private count = 0;

  constructor(private readonly nowS: () => number) {}

  get size(): number {
    return this.live.length;
  }

  add(wreck: Wreck): void {
    if (this.live.length >= MOST) this.live.shift();
    this.live.push({
      wreck,
      born: this.nowS() + (wreck.delay ?? 0),
      side: this.count++ % 2 === 0 ? 1 : -1,
    });
  }

  clear(): void {
    this.live = [];
  }

  /** Those to draw now; the ones that are gone are forgotten. */
  views(): WreckView[] {
    if (this.live.length === 0) return [];
    const now = this.nowS();
    this.live = this.live.filter((l) => now < l.born + l.wreck.seconds);
    const started = this.live.filter((l) => now >= l.born);
    return started.map(({ wreck, born, side }) => {
      const t = (now - born) / wreck.seconds;
      const falls = wreck.ending === Ending.Falls;
      const at = fallen(wreck, t);
      const spin = falls ? side * SPINS * Math.PI * 2 * t * t : 0;
      return {
        type: wreck.type,
        ending: wreck.ending,
        owner: wreck.owner,
        x: at.x,
        y: at.y,
        heading: wreck.heading + spin,
        gone: Math.min(255, Math.floor(t * 256)),
      };
    });
  }
}
