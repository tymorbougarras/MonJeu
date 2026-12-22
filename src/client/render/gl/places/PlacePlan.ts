/**
 * PlacePlan — who gets which piece of land. Everything that stands on the map
 * is laid out here, by one set of rules, so that nothing grows through
 * anything else:
 *
 *  1. each building the game knows (a site) owns a small core around its tile
 *     that nobody else may touch;
 *  2. what a site would like around it (a runway, a field, a quay) is laid out
 *     next, oldest site first, where the land is free;
 *  3. towns fill the blocks of the world's streets (Blocks.ts) with what is
 *     left, as high as the town is dense there;
 *  4. nothing tall hides a core behind it.
 *
 * Pure: the same sites on the same land always give the same plan, whatever
 * the order they came in. Lengths are quarter tiles, one atlas pixel each.
 */

import { PX, type Picture } from "./PlaceAtlas";

/** A building of the game, as the plan needs it. */
export interface Site {
  id: number;
  type: string;
  level: number;
  /** Tiles. */
  x: number;
  y: number;
  owner: number;
}

/** What the plan may ask of the map; tiles. */
export interface Land {
  ownerAt(x: number, y: number): number;
  isLand(x: number, y: number): boolean;
  /** Rails and the like, where nothing may stand. */
  taken(x: number, y: number): boolean;
  regionAt(x: number, y: number): number;
}

/**
 * What stood there in the last plan. A quarter that changes hands is not torn
 * down: it stays, under another flag.
 */
export interface Before {
  standing(s: Standing): boolean;
  /** Whose town laid a block there, 0 when nobody did. */
  townAt(x: number, y: number): number;
}
export const NOTHING_BEFORE: Before = {
  standing: () => false,
  townAt: () => 0,
};

/** One picture standing on the map. */
export interface Standing {
  picture: Picture;
  /** The middle of its south edge. */
  x: number;
  y: number;
  seed: number;
  /** How soon it goes up, 0 first. */
  turn: number;
}

/** Ground laid under them. The numbers are places.frag's. */
export const enum Ground {
  Suburb = 0,
  Town = 1,
  City = 2,
  Park = 3,
  Square = 4,
}

export interface Patch {
  kind: Ground;
  x: number;
  y: number;
  w: number;
  h: number;
  /** The country whose town or works it is. */
  owner: number;
  /** Cut off at that country's border: the land over it was never theirs. */
  cut: boolean;
  seed: number;
  turn: number;
}

/** Nothing but trees and bushes is as narrow as this. */
const TREE = 6.5;

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function overlap(a: Rect, b: Rect): boolean {
  return (
    a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
  );
}

/** The land given out so far around one part of the map. */
export class Survey {
  readonly standing: Standing[] = [];
  readonly patches: Patch[] = [];
  /** Cores first; whatever is claimed later must miss them all. */
  private readonly claims: Rect[] = [];
  private readonly cores: Rect[] = [];
  private readonly spots = new Map<Site, Spot>();

  constructor(
    readonly land: Land,
    readonly before: Before = NOTHING_BEFORE,
  ) {}

  core(site: Site): void {
    const spot = spotOf(this.land, site);
    this.spots.set(site, spot);
    this.cores.push(spot.core);
    this.claims.push(spot.core);
  }

  spot(site: Site): Spot {
    return this.spots.get(site)!;
  }

  claim(rect: Rect): void {
    this.claims.push(rect);
  }

  free(rect: Rect): boolean {
    return !this.claims.some((c) => overlap(c, rect));
  }

  /** All of it on dry land, clear of rails; `owner`'s, if one is given. */
  solid(rect: Rect, owner = 0): boolean {
    const x1 = Math.floor((rect.x + rect.w - 0.01) / PX);
    const y1 = Math.floor((rect.y + rect.h - 0.01) / PX);
    for (let y = Math.floor(rect.y / PX); y <= y1; y++) {
      for (let x = Math.floor(rect.x / PX); x <= x1; x++) {
        if (owner !== 0 && this.land.ownerAt(x, y) !== owner) return false;
        if (!this.land.isLand(x, y) || this.land.taken(x, y)) return false;
      }
    }
    return true;
  }

  /**
   * How high something may rise at `rect` before it hides a core behind it.
   */
  headroom(rect: Rect): number {
    let least = 99;
    for (const c of this.cores) {
      if (c.x >= rect.x + rect.w || rect.x >= c.x + c.w) continue;
      // A little may be covered: the foot of a yard.
      const gap = rect.y - (c.y + c.h) + 4;
      if (gap >= 0 && gap < least) least = gap;
    }
    return least;
  }

  stand(
    picture: Picture,
    x: number,
    y: number,
    seed: number,
    turn: number,
  ): void {
    this.standing.push({ picture, x, y, seed, turn });
  }

  /** Puts something up where its plot is free; false when it isn't. */
  put(
    picture: Picture,
    x: number,
    y: number,
    owner: number,
    seed: number,
    turn: number,
  ): boolean {
    const plot = plotOf(picture, x, y);
    const s = { picture, x, y, seed, turn };
    if (!this.free(plot)) return false;
    if (!this.solid(plot, this.before.standing(s) ? 0 : owner)) return false;
    // Trees may crowd together, nothing else may.
    if (picture.plot[0] > TREE) this.claims.push(plot);
    this.standing.push(s);
    return true;
  }

  /** Lays ground, cut at the border where it crosses one. */
  lay(
    kind: Ground,
    rect: Rect,
    owner: number,
    seed: number,
    turn: number,
  ): void {
    const cut = !this.within(rect, owner);
    this.patches.push({ kind, ...rect, owner, cut, seed, turn });
  }

  /** No other country's land in it: water and nobody's land don't matter. */
  private within(rect: Rect, owner: number): boolean {
    const x1 = Math.floor((rect.x + rect.w - 0.01) / PX);
    const y1 = Math.floor((rect.y + rect.h - 0.01) / PX);
    for (let y = Math.floor(rect.y / PX); y <= y1; y++) {
      for (let x = Math.floor(rect.x / PX); x <= x1; x++) {
        const o = this.land.ownerAt(x, y);
        if (o !== owner && o !== 0) return false;
      }
    }
    return true;
  }
}

/** Where a building of the game really stands. */
export interface Spot {
  /** The middle of its south edge. */
  x: number;
  y: number;
  /** The ground nobody else may touch. */
  core: Rect;
}

export const CORE_W = 28;
export const CORE_H = 19;
/** Steps aside a building takes to keep its feet dry, nearest first; tiles. */
const ASIDE = [
  [0, 0],
  [1, 0],
  [-1, 0],
  [0, -1],
  [0, 1],
  [2, 0],
  [-2, 0],
  [1, 1],
  [-1, 1],
  [1, -1],
  [-1, -1],
  [2, 1],
  [-2, 1],
  [2, -1],
  [-2, -1],
];

/** On its tile, or a step or two inland when that is at the water's edge. */
export function spotOf(land: Land, site: Site): Spot {
  let best = ASIDE[0];
  let least = Infinity;
  for (const step of ASIDE) {
    let wet = 0;
    for (let y = -2; y <= 2; y++) {
      for (let x = -3; x <= 3; x++) {
        if (!land.isLand(site.x + step[0] + x, site.y + step[1] + y)) wet++;
      }
    }
    // A step costs a little: a corner in the water is no reason to move far.
    const cost = wet + 1.5 * (Math.abs(step[0]) + Math.abs(step[1]));
    if (cost < least) {
      least = cost;
      best = step;
    }
  }
  const x = (site.x + best[0]) * PX;
  const y = (site.y + best[1]) * PX;
  const core = { x: x - 12, y: y - 7, w: CORE_W, h: CORE_H };
  return { x: x + 2, y: core.y + CORE_H - 4, core };
}

/** The ground a picture takes with its south edge's middle at x, y. */
export function plotOf(p: Picture, x: number, y: number): Rect {
  return {
    x: Math.round(x - p.plot[0] / 2),
    y: y - p.plot[1],
    w: p.plot[0],
    h: p.plot[1],
  };
}
