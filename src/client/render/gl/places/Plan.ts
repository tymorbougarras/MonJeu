/**
 * Plan — what the places of the map are made of, and who holds which piece of
 * land. Everything that stands on the map claims its ground in one common
 * book (Claims), so nothing ever grows through anything else: towns
 * (Town.ts), the works of the other buildings (Estate.ts) and the wild things
 * between them all ask it first.
 *
 * Lengths are atlas pixels, PX to a tile, unless they say tiles.
 */

import { PX, type Picture } from "./PlaceAtlas";
import type { Lay } from "./Styles";

/** A building of the game, as the plan needs it. */
export interface Site {
  id: number;
  type: string;
  level: number;
  /** Tiles. */
  x: number;
  y: number;
  owner: number;
  /** Still being built. */
  rising: boolean;
  /** Switched off for a while. */
  off: boolean;
}

/** What the plan may ask of the map; tiles. */
export interface Land {
  ownerAt(x: number, y: number): number;
  isLand(x: number, y: number): boolean;
  /** Rails and the like, where nothing may stand. */
  taken(x: number, y: number): boolean;
  /** Number of its style (Styles.ts). */
  styleAt(x: number, y: number): number;
}

/** How something looks because of what happens to its building. */
export const enum State {
  Well = 0,
  /** Switched off: grey, dark, still. */
  Off = 1,
  /** Not built yet, only shown where it would be: allowed there, or not. */
  Planned = 2,
  Refused = 3,
}

/** One picture standing on the map. */
export interface Thing {
  picture: Picture;
  /** The middle of its south edge. */
  x: number;
  y: number;
  seed: number;
  style: number;
  /** Shown from this zoom on: from afar, only what matters. */
  least: number;
  /** Out on the water, whose it is; 0 on land, which knows it itself. */
  afloat: number;
  state: State;
  born: number;
  /** When it begins to sink, 0 while it stands. */
  gone: number;
}

/** Ground laid under them. The numbers are ground.frag.glsl's. */
export const enum Ground {
  /** Settled earth round a house, with no edge of its own. */
  Yard = 0,
  Plaza = 1,
  /** A street from the top left corner of its rectangle to the bottom right. */
  Down = 2,
  /** ...and from the bottom left one to the top right. */
  Up = 3,
  /** Runways go from corner to corner, like streets. */
  Runway = 4,
  Pier = 5,
  /** Fields: a patchwork, one crop, rows of bushes; the crowns of a wood. */
  Fields = 6,
  Wheat = 7,
  Rows = 8,
  Forest = 9,
  Rubble = 10,
  RunwayUp = 11,
}

/** How a street is dressed. */
export const enum Dress {
  Plain = 0,
  /** A broken line down the middle. */
  Lane = 1,
  /** Stone quays: a canal. */
  Quay = 2,
  /** Two ruts. */
  Ruts = 3,
}

export interface Patch extends Rect {
  kind: Ground;
  material: number;
  /** Pixels across, for streets. */
  wide: number;
  /** For fields, how they are cut (Lay). */
  dress: Dress | Lay;
  /** The only country it shows on, 0 all of them. */
  only: number;
  seed: number;
  style: number;
  least: number;
  born: number;
  gone: number;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Things that come and go together: a house, its yard and its tree. */
export interface Bundle {
  site: number;
  /** The building itself, not something that belongs to it. */
  main: boolean;
  things: Thing[];
  patches: Patch[];
  claims: Claim[];
  standing: boolean;
}

export const enum Held {
  /** The ground of a building of the game, held from the day it is there. */
  Core = 0,
  /** What it needs around it. */
  Part = 1,
  Street = 2,
  House = 3,
  Tree = 4,
}

export interface Claim extends Rect {
  held: Held;
  bundle: Bundle;
}

const BUCKET = 32;
const ROW = 4096;

/** Who holds which ground. */
export class Claims {
  private readonly buckets = new Map<number, Claim[]>();

  get empty(): boolean {
    return this.buckets.size === 0;
  }

  add(claim: Claim): void {
    this.each(claim, (key) => {
      const list = this.buckets.get(key);
      if (list === undefined) this.buckets.set(key, [claim]);
      else list.push(claim);
    });
  }

  remove(claim: Claim): void {
    this.each(claim, (key) => {
      const list = this.buckets.get(key);
      const at = list?.indexOf(claim) ?? -1;
      if (at >= 0) list!.splice(at, 1);
      if (list?.length === 0) this.buckets.delete(key);
    });
  }

  /** Whatever holds a part of `rect`; the same claim may come twice. */
  hits(rect: Rect): Claim[] {
    const out: Claim[] = [];
    this.each(rect, (key) => {
      for (const c of this.buckets.get(key) ?? []) {
        if (overlap(c, rect)) out.push(c);
      }
    });
    return out;
  }

  /** Nobody but `but` holds any of it. */
  free(rect: Rect, but: Bundle | null = null): boolean {
    return this.hits(rect).every((c) => c.bundle === but);
  }

  private each(r: Rect, f: (key: number) => void): void {
    const x1 = Math.floor((r.x + r.w) / BUCKET);
    const y1 = Math.floor((r.y + r.h) / BUCKET);
    for (let y = Math.floor(r.y / BUCKET); y <= y1; y++) {
      for (let x = Math.floor(r.x / BUCKET); x <= x1; x++) f(y * ROW + x);
    }
  }
}

export function overlap(a: Rect, b: Rect): boolean {
  return (
    a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
  );
}

export function grown(r: Rect, by: number): Rect {
  return { x: r.x - by, y: r.y - by, w: r.w + 2 * by, h: r.h + 2 * by };
}

/** Where places are put up and taken down (PlaceMap.ts). */
export interface Stage {
  readonly land: Land;
  readonly claims: Claims;
  /** Puts a bundle up, `delay` seconds after what caused it. */
  raise(bundle: Bundle, delay: number): void;
  raze(bundle: Bundle, delay: number): void;
}

/** What a building of the game has made of its surroundings. */
export interface Place {
  /** Makes it what it should be by now. */
  tend(site: Site, rank: Rank, now: number): void;
  /** Everything of it that stands. */
  bundles(): Bundle[];
  /** Something it wants had no room: worth another look later. */
  readonly wanting: boolean;
}

/** How great a city is, with its neighbours. */
export interface Rank {
  /** Its own levels, and a part of those near by. */
  mass: number;
  /** The greatest of the cities that touch. */
  first: boolean;
  /** Nobody near has this region's monument yet. */
  pride: boolean;
}

export function bundleOf(site: number, main = false): Bundle {
  return { site, main, things: [], patches: [], claims: [], standing: false };
}

/** All of it dry land; `owner`'s, if one is given; clear of rails or not. */
export function solid(land: Land, r: Rect, owner = 0, rails = false): boolean {
  const x1 = Math.floor((r.x + r.w - 0.01) / PX);
  const y1 = Math.floor((r.y + r.h - 0.01) / PX);
  for (let y = Math.floor(r.y / PX); y <= y1; y++) {
    for (let x = Math.floor(r.x / PX); x <= x1; x++) {
      if (owner !== 0 && land.ownerAt(x, y) !== owner) return false;
      if (!land.isLand(x, y)) return false;
      if (!rails && land.taken(x, y)) return false;
    }
  }
  return true;
}

/** Where a building of the game really stands. */
export interface Spot {
  /** The middle of its south edge. */
  x: number;
  y: number;
  /** The ground nobody else may touch. */
  core: Rect;
}

/** Cities keep 6 tiles from one another: two cores never meet. */
export const CORE_W = 30;
export const CORE_H = 22;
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
];

/** On its tile, or a step inland when that is at the water's edge. */
export function spotOf(land: Land, site: Site): Spot {
  let best = ASIDE[0];
  let least = Infinity;
  for (const step of ASIDE) {
    let wet = 0;
    for (let y = -1; y <= 1; y++) {
      for (let x = -2; x <= 2; x++) {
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
  const x = (site.x + best[0] + 0.5) * PX;
  const y = (site.y + best[1] + 0.5) * PX;
  return {
    x,
    y: y + 7,
    core: { x: x - CORE_W / 2, y: y - 9, w: CORE_W, h: CORE_H },
  };
}
