/**
 * BuildingSites — rich countries build: next to their greatest cities, one
 * crane each over a wall going up, on ground nobody uses. It goes when the
 * town takes the ground or the country is no longer rich. Drawing only.
 */

import { dice } from "../places/Dice";

/** A city of the game. */
export interface City {
  id: number;
  x: number;
  y: number;
  owner: number;
  level: number;
}

export interface BuildingSite {
  /** The middle of its foot, tiles. */
  x: number;
  y: number;
  owner: number;
  /** 0..1, always the same for the same city. */
  seed: number;
  /** Seconds. */
  born: number;
}

/** The foot of a site, tiles. */
export const FOOT = { w: 6, h: 2 };
/** A country starts building when it is this rich, and stops below that. */
const STARTS = 0.4;
const STOPS = 0.25;
/** Cities with a site in one country, and the least of them, levels. */
const MOST = 8;
const LEAST_LEVEL = 2;
/** Places looked for at each look. */
const TRIES = 6;
/** Where from its city: beside and behind it, clear of its sign below. */
const BESIDE: readonly (readonly [number, number])[] = [
  [9, -2],
  [-9, -2],
  [8, -7],
  [-8, -7],
  [12, 2],
  [-12, 2],
  [0, -11],
  [13, -5],
  [-13, -5],
];
/** Clear ground around the foot, tiles: a border is never touched. */
const CLEAR = 2;

export interface Surroundings {
  ownerAt(x: number, y: number): number;
  /** Something is built in that rectangle, tiles. */
  built(x: number, y: number, w: number, h: number): boolean;
}

export class BuildingSites {
  /** By the number of their city. */
  readonly sites = new Map<number, BuildingSite>();

  constructor(private readonly around: Surroundings) {}

  /** Once in a while. True when a site came or went. */
  look(
    cities: Iterable<City>,
    rich: (owner: number) => number,
    second: number,
  ): boolean {
    const wanted = new Map<number, City[]>();
    const there = new Map<number, City>();
    for (const c of cities) {
      there.set(c.id, c);
      if (c.level < LEAST_LEVEL || rich(c.owner) < STARTS) continue;
      const list = wanted.get(c.owner);
      if (list === undefined) wanted.set(c.owner, [c]);
      else list.push(c);
    }
    let changed = false;
    const count = new Map<number, number>();
    for (const [id, site] of this.sites) {
      const city = there.get(id);
      if (
        city === undefined ||
        city.owner !== site.owner ||
        rich(site.owner) < STOPS ||
        !this.free(site.x, site.y, site.owner)
      ) {
        this.sites.delete(id);
        changed = true;
        continue;
      }
      count.set(site.owner, (count.get(site.owner) ?? 0) + 1);
    }
    let tries = TRIES;
    for (const [owner, list] of wanted) {
      let room = MOST - (count.get(owner) ?? 0);
      if (room <= 0) continue;
      list.sort((a, b) => b.level - a.level || a.id - b.id);
      for (const city of list.slice(0, MOST)) {
        if (this.sites.has(city.id)) continue;
        if (room-- <= 0 || tries-- <= 0) break;
        const place = this.place(city);
        if (place === null) continue;
        this.sites.set(city.id, {
          ...place,
          owner,
          seed: dice(city.x, city.y, 941),
          born: second,
        });
        changed = true;
      }
    }
    return changed;
  }

  clear(): void {
    this.sites.clear();
  }

  private place({ x, y, owner }: City): { x: number; y: number } | null {
    const first = Math.floor(dice(x, y, 940) * 4);
    for (let i = 0; i < BESIDE.length; i++) {
      // Any of the four nearest first.
      const [dx, dy] = BESIDE[i < 4 ? (i + first) % 4 : i];
      if (this.free(x + dx, y + dy, owner)) return { x: x + dx, y: y + dy };
    }
    return null;
  }

  private free(x: number, y: number, owner: number): boolean {
    const left = x - FOOT.w / 2;
    const top = y - FOOT.h;
    if (this.around.built(left, top, FOOT.w, FOOT.h)) return false;
    for (let j = top - CLEAR; j <= y + CLEAR; j++) {
      for (let i = left - CLEAR; i <= left + FOOT.w + CLEAR; i++) {
        if (this.around.ownerAt(i, j) !== owner) return false;
      }
    }
    return true;
  }
}
