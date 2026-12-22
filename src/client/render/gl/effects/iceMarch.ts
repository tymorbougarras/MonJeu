/**
 * Armies that go over the water on foot: a loose column from one bank to the
 * other for as long as the attack lasts. Its last soldiers finish the way
 * when it ends; when the ice breaks they fall through it, or run. No WebGL
 * here, and times are seconds of the game: a paused game stands still.
 */

import type { Area } from "../influence/InfluenceBoard";

/** What the game says of a crossing. */
export interface CrossingNews {
  attack: string;
  owner: number;
  from: number;
  to: number;
  troops: number;
  open: boolean;
  broke: boolean;
}

/** One crossing, as it is drawn. */
export interface Crossing {
  owner: number;
  /** The middle of the bank they leave, tiles; the way over, and how long. */
  x: number;
  y: number;
  wayX: number;
  wayY: number;
  long: number;
  /** How many they are, 0..1. */
  crowd: number;
  seed: number;
  openAt: number;
  /** When it ended, and whether the ice broke under them. */
  shutAt: number | null;
  broke: boolean;
  heardAt: number;
}

/** Tiles a second. */
export const PACE = 4.5;
/** Seconds their tracks last after them. */
export const TRACKS_LAST = 9;
/** The game says every 2 s that it goes on: after so long without, it does
 *  not (a game rewound, or taken up again elsewhere). */
const SILENCE = 5;
/** Troops (as the engine counts them) that make a few men, and a crowd. */
const FEW = 5_000;
const MANY = 1_500_000;
/** Half the width of the column, tiles: of a few men, and what a crowd adds. */
const NARROW = 0.9;
const WIDER = 2.6;
/** It is drawn so far beyond its banks and its sides. */
const MARGIN = 2.5;

export function crowdOf(troops: number): number {
  const t = Math.log(Math.max(troops, 1) / FEW) / Math.log(MANY / FEW);
  return Math.min(1, Math.max(0.08, t));
}

export function halfWidth({ crowd }: Crossing): number {
  return NARROW + WIDER * crowd;
}

export function areaOf(c: Crossing): Area {
  const aside = halfWidth(c) + MARGIN;
  const x = c.x + c.wayX * c.long;
  const y = c.y + c.wayY * c.long;
  return {
    minX: Math.min(c.x, x) - aside,
    minY: Math.min(c.y, y) - aside,
    maxX: Math.max(c.x, x) + aside,
    maxY: Math.max(c.y, y) + aside,
  };
}

/** How far the first of them have walked, and had when it ended. */
export function walked(
  c: Crossing,
  now: number,
): { head: number; shut: number | null } {
  const until = (t: number) => (t - c.openAt) * PACE;
  // Those on the ice as it breaks don't walk on.
  const stop = c.shutAt !== null && c.broke ? c.shutAt : now;
  return {
    head: until(stop),
    shut: c.shutAt === null ? null : until(c.shutAt),
  };
}

export class IceMarches {
  private readonly crossings = new Map<string, Crossing>();
  private count = 0;

  constructor(private readonly mapW: number) {}

  get empty(): boolean {
    return this.crossings.size === 0;
  }

  /** Returns the crossing that has just lost its ice, if this says so. */
  tell(news: CrossingNews, now: number): Crossing | null {
    const key = `${news.attack}:${news.from}:${news.to}`;
    let c = this.crossings.get(key);
    if (!news.open) {
      if (c === undefined || c.shutAt !== null) return null;
      c.shutAt = now;
      c.broke = news.broke;
      return c.broke ? c : null;
    }
    if (c === undefined || c.shutAt !== null) {
      const x = news.from % this.mapW;
      const y = Math.floor(news.from / this.mapW);
      const dx = (news.to % this.mapW) - x;
      const dy = Math.floor(news.to / this.mapW) - y;
      const long = Math.hypot(dx, dy);
      if (long === 0) return null;
      c = {
        owner: news.owner,
        x: x + 0.5,
        y: y + 0.5,
        wayX: dx / long,
        wayY: dy / long,
        long,
        crowd: 0,
        seed: this.count++ % 97,
        openAt: now,
        shutAt: null,
        broke: false,
        heardAt: now,
      };
      // Another turn of the same attack: the tracks of the last one stay.
      this.crossings.delete(key);
      this.crossings.set(key, c);
    }
    c.crowd = crowdOf(news.troops);
    c.heardAt = now;
    return null;
  }

  /** Those there is something to see of. */
  shown(now: number): Crossing[] {
    const out: Crossing[] = [];
    for (const [key, c] of this.crossings) {
      if (c.shutAt === null && now - c.heardAt > SILENCE) c.shutAt = now;
      const over = c.shutAt !== null && now - c.shutAt > TRACKS_LAST;
      // Back in time, before it began: another game, or a rewind.
      if (over || now < c.openAt - 1) this.crossings.delete(key);
      else out.push(c);
    }
    return out;
  }
}
