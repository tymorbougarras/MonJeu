/**
 * Weather — the showers of the world: where each stands at a given second of
 * the game, how strong, and when its lightning strikes. A pure sum of the
 * time: nothing is kept, so a replay, a resumed game and the sound all see
 * the same sky. No WebGL, and no rule of the game reads it.
 *
 * The sky has a fixed number of berths. In each, one shower after another is
 * born somewhere fitting for the season (Climate.ts), drifts with the winds
 * of its latitude, and dies away.
 */

import { Dice, dice } from "../places/Dice";
import {
  type Calendar,
  Cold,
  type Sky,
  thunder,
  wetness,
  yearOf,
} from "./Climate";
import { BANDS, SHAPES } from "./CloudShapes";

export interface Shower {
  readonly key: number;
  readonly kind: Sky;
  /** Middle, tiles. */
  x: number;
  y: number;
  /** Half its width and height, tiles. */
  readonly wide: number;
  readonly tall: number;
  /** Its outline (CloudShapes.ts), mirrored or not. */
  readonly shape: number;
  readonly mirrored: boolean;
  /** 0..1: it gathers, and thins out at its end. */
  strength: number;
}

/** A small cloud of fair weather: only its shadow is seen. */
export type Cloud = Omit<Shower, "kind">;

export interface Strike {
  /** Of the game. */
  second: number;
  x: number;
  y: number;
  /** 0..1 */
  power: number;
  shape: number;
}

/** Showers at once over the whole Earth, where the climate lets them. */
const BERTHS = 26;
/** Places looked at for each: nowhere wet enough, no shower. */
const LOOKS = 5;
/** Seconds a shower lasts, those it takes to gather and to thin out. */
const LASTS: readonly [number, number] = [70, 120];
const GATHERS = 14;
const THINS = 18;
/** Half its width, tiles, by kind. */
const WIDTHS: Readonly<Record<Sky, readonly [number, number]>> = {
  rain: [48, 92],
  storm: [44, 78],
  snow: [55, 100],
};
/** Tiles a second. */
const DRIFTS: readonly [number, number] = [0.7, 1.5];
/** Seconds between two flashes of one storm: rare, or nobody looks up. */
const FLASHES: readonly [number, number] = [7, 12];

const FLOCKS = 22;
const FLOCK_LASTS = 150;

/** The map's degrees (places/Styles.ts). */
const lonOf = (u: number) => u * 362.7 - 169.6;

/** Westward near the equator, eastward beyond the thirties. */
function windAt(lat: number): number {
  return Math.abs(lat) < 27 ? -1 : 1;
}

export class Weather {
  private readonly cold: Cold;

  constructor(
    private readonly mapW: number,
    private readonly mapH: number,
  ) {
    this.cold = new Cold(mapW, mapH);
  }

  /** The showers over the world at that second of the game. */
  at(second: number, calendar: Calendar): Shower[] {
    const all: Shower[] = [];
    for (let i = 0; i < BERTHS; i++) {
      const s = this.berth(i, second, calendar);
      if (s !== null) all.push(s);
    }
    return all;
  }

  private berth(i: number, second: number, calendar: Calendar): Shower | null {
    // Each berth has its own pace, so that they never change together.
    const pace = LASTS[1] + 8 + dice(i, 1, 900) * 30;
    const since = second + dice(i, 2, 900) * pace;
    const turn = Math.floor(since / pace);
    const age = since - turn * pace;
    const d = new Dice(i * 4099 + turn, 901);
    const lasts = LASTS[0] + d.next() * (LASTS[1] - LASTS[0]);
    if (age >= lasts) return null;
    const born = second - age;
    const year = yearOf(born, calendar);
    for (let look = 0; look < LOOKS; look++) {
      const u = d.next();
      // Degrees of latitude are not worth the same land: fewer near the poles.
      const lat = (Math.asin(d.next() * 1.94 - 0.97) * 180) / Math.PI;
      const v = (90.3 - lat) / 175.5;
      const luck = d.next();
      const loud = d.next();
      const size = d.next();
      const form = d.next();
      const lon = lonOf(u);
      if (luck > wetness(lat, lon, year)) continue;
      const snows = this.cold.snows(
        u * this.mapW,
        v * this.mapH,
        born,
        calendar,
      );
      const kind: Sky = snows
        ? "snow"
        : loud < thunder(lat, year)
          ? "storm"
          : "rain";
      const [least, most] = WIDTHS[kind];
      // The lows of the middle latitudes trail long bands behind them.
      const band = kind !== "storm" && Math.abs(lat) > 30 && form > 0.45;
      const shape = band
        ? SHAPES - BANDS + Math.floor(d.next() * BANDS)
        : Math.floor(d.next() * (SHAPES - BANDS));
      const wide = (least + size * (most - least)) * (band ? 1.35 : 1);
      const way = windAt(lat);
      const pull = DRIFTS[0] + d.next() * (DRIFTS[1] - DRIFTS[0]);
      const climb = (d.next() - 0.5) * 0.5;
      return {
        key: i * 100_000 + turn,
        kind,
        x: u * this.mapW + way * pull * (age - lasts / 2),
        y: v * this.mapH + climb * (age - lasts / 2),
        wide,
        tall: wide * (2 / 3),
        shape,
        mirrored: d.next() < 0.5,
        strength: Math.min(1, age / GATHERS, (lasts - age) / THINS),
      };
    }
    return null;
  }

  /** Small clouds in loose flocks, over the sea and the land alike. */
  clouds(second: number): Cloud[] {
    const all: Cloud[] = [];
    for (let i = 0; i < FLOCKS; i++) {
      const since = second + dice(i, 3, 902) * FLOCK_LASTS;
      const turn = Math.floor(since / FLOCK_LASTS);
      const age = since - turn * FLOCK_LASTS;
      const d = new Dice(i * 4099 + turn, 903);
      const x = d.next() * this.mapW;
      const lat = (Math.asin(d.next() * 1.8 - 0.9) * 180) / Math.PI;
      const y = ((90.3 - lat) / 175.5) * this.mapH;
      const pull = windAt(lat) * (1 + d.next() * 0.8);
      const strength = Math.min(1, age / 12, (FLOCK_LASTS - age) / 12);
      const many = d.whole(3, 6);
      for (let k = 0; k < many; k++) {
        const wide = 9 + d.next() * 15;
        all.push({
          key: i * 100 + k,
          x: x + (d.next() - 0.5) * 210 + pull * (age - FLOCK_LASTS / 2),
          y: y + (d.next() - 0.5) * 110,
          wide,
          tall: wide * (2 / 3),
          shape: d.whole(0, SHAPES - BANDS - 1),
          mirrored: d.next() < 0.5,
          strength,
        });
      }
    }
    return all;
  }

  /** The flashes of these storms after `from`, up to `to`. */
  strikes(storms: readonly Shower[], from: number, to: number): Strike[] {
    const out: Strike[] = [];
    for (const s of storms) {
      if (s.kind !== "storm" || s.strength < 0.6) continue;
      const every =
        FLASHES[0] + dice(s.key, 4, 904) * (FLASHES[1] - FLASHES[0]);
      const first = Math.floor(from / every);
      for (let n = first; n * every <= to; n++) {
        const d = new Dice(s.key + n * 31, 905);
        // Now and then one is missed, so that nobody can count them.
        if (d.next() < 0.3) continue;
        const second = (n + d.next() * 0.8) * every;
        if (second <= from || second > to) continue;
        const a = d.next() * Math.PI * 2;
        const far = Math.sqrt(d.next()) * 0.55;
        out.push({
          second,
          x: s.x + Math.cos(a) * far * s.wide,
          y: s.y + Math.sin(a) * far * s.tall,
          power: 0.45 + 0.55 * d.next(),
          shape: Math.floor(d.next() * 64),
        });
      }
    }
    return out;
  }
}

/** How much of what is in view is under it. */
export interface SkyInView {
  /** 0..1 each: the share of the screen it falls on. */
  rain: number;
  snow: number;
  storm: number;
  /** Where that leans: -1 the left of the screen, 1 the right. */
  lean: number;
}

export const CLEAR: SkyInView = { rain: 0, snow: 0, storm: 0, lean: 0 };

/** Part of a shower's rectangle that its outline fills, about. */
const FILLED = 0.6;

/** `view`: corners of the screen, tiles. */
export function skyInView(
  showers: readonly Shower[],
  view: { minX: number; minY: number; maxX: number; maxY: number },
): SkyInView {
  const area = (view.maxX - view.minX) * (view.maxY - view.minY);
  if (area <= 0) return CLEAR;
  const sky = { rain: 0, snow: 0, storm: 0, lean: 0 };
  const half = (view.maxX - view.minX) / 2;
  const middle = (view.maxX + view.minX) / 2;
  let whole = 0;
  for (const s of showers) {
    const left = Math.max(view.minX, s.x - s.wide);
    const right = Math.min(view.maxX, s.x + s.wide);
    const top = Math.max(view.minY, s.y - s.tall);
    const bottom = Math.min(view.maxY, s.y + s.tall);
    if (right <= left || bottom <= top) continue;
    const share =
      (((right - left) * (bottom - top)) / area) * FILLED * s.strength;
    sky[s.kind] = Math.min(1, sky[s.kind] + share / FILLED);
    sky.lean += share * (((left + right) / 2 - middle) / half);
    whole += share;
  }
  if (whole > 0) sky.lean = Math.max(-1, Math.min(1, sky.lean / whole));
  return sky;
}

/** What the sky does over one tile. */
export interface SkyAt {
  falls: Sky | "none";
  /** How hard it falls, 0..1. */
  how: number;
  /** A cloud goes by, whether anything falls from it or not. */
  cloud: boolean;
  aurora: boolean;
  /** Seconds of the game until it no longer falls there, null when nothing
   *  does. */
  left: number | null;
}
