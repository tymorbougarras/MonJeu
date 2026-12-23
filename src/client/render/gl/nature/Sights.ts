/**
 * Sights — the known places of the Earth where they really are (scripts/
 * sovnation/nature_sights.py): the Grand Canyon, Uluru, Niagara. Nobody can do
 * anything with them. Trees, houses and fields keep off their ground, roads run
 * over it; a building of the game in its middle takes it, and gives it back
 * when it falls. They are there before anything is built: whoever builds knows.
 */

import atlas from "resources/atlases/nature-sights.json";
import { PX } from "../places/PlaceAtlas";
import {
  type Bundle,
  bundleOf,
  type Claim,
  type Claims,
  Held,
} from "../places/Plan";
import { BURN, type Harms, HEALED } from "./Harms";
import { CHUNK_H, CHUNK_W } from "./Lattice";

export type SightName = keyof typeof atlas.sights;

/** The world their places are measured on, tiles. */
const WORLD = [4120, 2060];
/** Those that stand in the sea of the map. */
const ISLES: readonly SightName[] = ["djerba"];
/** Rows of the picture to a stretch of `holds`. */
const STRETCH = 2 * PX;
/** Steps in which a burn heals. */
const STEPS = 8;

interface Raw {
  tile: number[];
  at: number[];
  rise: number;
  holds: number[][];
  falls?: boolean;
}

export interface Sight {
  readonly name: SightName;
  /** Its picture on the map and in the atlas, pixels. */
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly from: readonly [x: number, y: number];
  readonly rise: number;
  /** Water falls in it. */
  readonly falls: boolean;
  /** It stands in the sea of the map. */
  readonly isle: boolean;
  readonly ground: readonly Claim[];
  /** Nothing is built on it. */
  stands: boolean;
  /** How burnt it is, 0..STEPS. */
  burnt: number;
}

/** What it needs of whoever keeps the ground. */
export interface Keeper {
  readonly claims: Pick<Claims, "hits"> & Partial<Claims>;
  /** What grew or was put there by itself goes away. */
  clear?(wild: Bundle): void;
}

export class Sights {
  readonly all: readonly Sight[];
  private readonly isles: readonly Sight[];
  /** Those a chunk shows a part of, by its number. */
  private readonly chunks = new Map<number, Sight[]>();
  private readonly wide: number;
  private turn = 0;

  constructor(
    private readonly soil: Keeper,
    mapW: number,
    mapH: number,
  ) {
    this.wide = Math.ceil(mapW / CHUNK_W);
    const known = mapW === WORLD[0] && mapH === WORLD[1];
    const sights = Object.entries(atlas.sights) as [SightName, Raw][];
    this.all = known ? sights.map(([name, raw]) => sightOf(name, raw)) : [];
    this.isles = this.all.filter((s) => s.isle);
    for (const s of this.all) {
      this.settle(s);
      for (const key of this.chunksOf(s)) {
        const here = this.chunks.get(key);
        if (here === undefined) this.chunks.set(key, [s]);
        else here.push(s);
      }
    }
  }

  /** The sights of a chunk; none in nearly all of them. */
  in(chunk: number): readonly Sight[] | undefined {
    return this.chunks.get(chunk);
  }

  shows(chunk: number): boolean {
    return this.chunks.get(chunk)?.some((s) => s.stands) ?? false;
  }

  chunksOf({ x, y, w, h }: Sight): number[] {
    const out: number[] = [];
    const [cw, ch] = [CHUNK_W * PX, CHUNK_H * PX];
    for (let j = Math.floor(y / ch); j * ch < y + h; j++) {
      for (let i = Math.floor(x / cw); i * cw < x + w; i++) {
        out.push(j * this.wide + i);
      }
    }
    return out;
  }

  /** Has a look at the next one, one a turn of the game: it, if it is not
   *  what it was. */
  tend(clock: number, harms: Harms): Sight | null {
    if (this.all.length === 0) return null;
    this.turn = (this.turn + 1) % this.all.length;
    const s = this.all[this.turn];
    const [stood, burnt] = [s.stands, s.burnt];
    if (s.stands === this.built(s)) {
      if (s.stands) this.leave(s);
      else this.settle(s);
    }
    s.burnt = burn(s, clock, harms);
    return s.stands === stood && s.burnt === burnt ? null : s;
  }

  /** The one drawn at that point (tiles, and parts of them), or null. */
  at(x: number, y: number): Sight | null {
    const [px, py] = [x * PX, y * PX];
    const chunk = Math.floor(y / CHUNK_H) * this.wide + Math.floor(x / CHUNK_W);
    for (const s of this.chunks.get(chunk) ?? []) {
      if (!s.stands) continue;
      // It rises over the ground it holds.
      const on = s.ground.some(
        (c) =>
          px >= c.x && px < c.x + c.w && py >= c.y - s.rise && py < c.y + c.h,
      );
      if (on) return s;
    }
    return null;
  }

  /** An island is there, where the map has water: nothing swims or lies on
   *  it. In tiles. */
  isle(x: number, y: number): boolean {
    for (const s of this.isles) {
      const [px, py] = [x * PX - s.x, y * PX - s.y];
      if (px >= 0 && py >= 0 && px < s.w && py < s.h) return true;
    }
    return false;
  }

  private settle(s: Sight): void {
    for (const c of s.ground) {
      for (const { held, bundle } of this.soil.claims.hits(c)) {
        if (held === Held.Wild && bundle.standing) this.soil.clear?.(bundle);
      }
      this.soil.claims.add?.(c);
    }
    s.stands = true;
  }

  private leave(s: Sight): void {
    for (const c of s.ground) this.soil.claims.remove?.(c);
    s.stands = false;
  }

  /** Somebody has built in the middle of it; at its edge they stand together. */
  private built({ x, y, w, h, rise }: Sight): boolean {
    const deep = h - rise;
    const middle = {
      x: x + w * 0.3,
      y: y + rise + deep * 0.25,
      w: w * 0.4,
      h: deep * 0.5,
    };
    return this.soil.claims.hits(middle).some((c) => c.held === Held.Core);
  }
}

/** How burnt it is by now, 0..STEPS. */
function burn(s: Sight, clock: number, harms: Harms): number {
  if (harms.empty) return 0;
  let [sum, n] = [0, 0];
  const y1 = (s.y + s.h) / PX;
  for (let y = (s.y + s.rise) / PX; y < y1; y += BURN) {
    for (let x = s.x / PX; x < (s.x + s.w) / PX; x += BURN) {
      const fire = harms.at(x, y);
      n++;
      if (fire === undefined || fire.at > clock) continue;
      const heals = Math.max(0, 1 - (clock - fire.at) / HEALED);
      sum += Math.min(1, fire.hard) * Math.sqrt(heals);
    }
  }
  return Math.round((sum / n) * STEPS);
}

function sightOf(name: SightName, raw: Raw): Sight {
  const [tx, ty] = raw.tile;
  const [ax, ay, w, h] = raw.at;
  // Never `standing`: no war and nobody's houses take it down.
  const bundle = bundleOf(-300);
  return {
    name,
    x: tx * PX,
    y: ty * PX - raw.rise,
    w,
    h,
    from: [ax, ay],
    rise: raw.rise,
    falls: raw.falls === true,
    isle: ISLES.includes(name),
    ground: raw.holds.map(([x0, x1], row) => ({
      x: tx * PX + x0,
      y: ty * PX + row * STRETCH,
      w: x1 - x0,
      h: Math.min(STRETCH, h - raw.rise - row * STRETCH),
      held: Held.Tree,
      bundle,
      soft: true,
    })),
    stands: false,
    burnt: 0,
  };
}

/** How burnt, 0..1. */
export const burntOf = (s: Sight): number => s.burnt / STEPS;
