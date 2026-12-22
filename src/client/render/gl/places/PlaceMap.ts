/**
 * PlaceMap — keeps the plan of the whole world up to date, one square of land
 * at a time. A square is planned again when a building near it, or the owner
 * of its land, changed; what was there before stays as it is, what is new goes
 * up from the middle of the town outward, what has to go sinks.
 */

import { PX } from "./PlaceAtlas";
import {
  type Before,
  type Land,
  type Patch,
  type Rect,
  type Site,
  type Standing,
  Survey,
} from "./PlacePlan";
import { buildTowns, FURTHEST, type Hill, hills } from "./Towns";

/** Side of a square, tiles. */
export const SQUARE = 48;
/** A building changes the plan this far around it, tiles. */
const REACH = FURTHEST / PX + 12;
/** Land changes hands all the time at a front: at most one plan in this long. */
const CALM = 2.5;
/** What stood there when the game was loaded is not built before our eyes. */
export const LONG_AGO = -1000;
/** Seconds from one house to the next, by its distance (tiles). */
const PACE = 0.12;
/** Seconds a picture takes to sink away. */
export const SINKS = 0.5;

/** A picture or a patch with its life. */
export interface Placed<T> {
  what: T;
  born: number;
  /** When it began to sink, 0 while it stands. */
  gone: number;
}

export interface Square {
  standing: Placed<Standing>[];
  patches: Placed<Patch>[];
  /** Counts the plans: the pass reads it to see what changed. */
  version: number;
}

interface Cell extends Square {
  stale: boolean;
  /** Not before then. */
  after: number;
  planned: boolean;
  /** When the last of what sinks is gone, 0 when nothing does. */
  clear: number;
}

const CITY = "City";

function sameSite(a: Site, b: Site): boolean {
  return (
    a.level === b.level &&
    a.owner === b.owner &&
    a.x === b.x &&
    a.y === b.y &&
    a.type === b.type
  );
}

export class PlaceMap {
  private readonly cells = new Map<number, Cell>();
  private sites = new Map<number, Site>();
  private readonly wide: number;
  private synced = false;
  private stale = new Set<number>();

  constructor(
    private readonly land: Land,
    mapW: number,
    private readonly now: () => number,
  ) {
    this.wide = Math.ceil(mapW / SQUARE);
  }

  /** Every building of the game, as it stands. */
  update(sites: Map<number, Site>): void {
    const near: Site[] = [];
    for (const [id, site] of sites) {
      const before = this.sites.get(id);
      if (before === undefined) near.push(site);
      else if (!sameSite(before, site)) near.push(before, site);
    }
    for (const [id, site] of this.sites) if (!sites.has(id)) near.push(site);
    this.sites = sites;
    for (const s of near) this.touch(s.x, s.y, REACH, 0);
    this.synced = true;
  }

  /** A tile changed hands. */
  taken(x: number, y: number): void {
    const cell = this.cells.get(this.keyOf(x, y));
    if (cell === undefined || cell.stale || !cell.planned) return;
    if (cell.standing.length === 0 && cell.patches.length === 0) return;
    cell.stale = true;
    cell.after = this.now() + CALM;
    this.stale.add(this.keyOf(x, y));
  }

  /** Tracks were laid or taken up in these rows of tiles. */
  railsLaid(from: number, to: number): void {
    const y0 = Math.floor(from / SQUARE);
    const y1 = Math.floor(to / SQUARE);
    for (const [key, cell] of this.cells) {
      const y = Math.floor(key / this.wide);
      if (y < y0 || y > y1 || cell.stale) continue;
      cell.stale = true;
      cell.after = this.now();
      this.stale.add(key);
    }
  }

  private keyOf(x: number, y: number): number {
    return Math.floor(y / SQUARE) * this.wide + Math.floor(x / SQUARE);
  }

  private touch(x: number, y: number, reach: number, wait: number): void {
    const x0 = Math.max(0, Math.floor((x - reach) / SQUARE));
    const x1 = Math.min(this.wide - 1, Math.floor((x + reach) / SQUARE));
    const y0 = Math.max(0, Math.floor((y - reach) / SQUARE));
    const y1 = Math.floor((y + reach) / SQUARE);
    for (let cy = y0; cy <= y1; cy++) {
      for (let cx = x0; cx <= x1; cx++) {
        const key = cy * this.wide + cx;
        let cell = this.cells.get(key);
        if (cell === undefined) {
          cell = {
            standing: [],
            patches: [],
            version: 0,
            stale: true,
            after: 0,
            // Reached for the first time: built before our eyes, unless the
            // game has only just been loaded.
            planned: this.synced,
            clear: 0,
          };
          this.cells.set(key, cell);
        }
        cell.stale = true;
        cell.after = this.now() + wait;
        this.stale.add(key);
      }
    }
  }

  /**
   * Plans what is stale and in view (tiles), for at most `budget`
   * milliseconds. True when something changed.
   */
  work(view: Bounds, budget: number): boolean {
    if (this.stale.size === 0) return false;
    const now = this.now();
    const until = performance.now() + budget;
    let changed = false;
    for (const key of this.stale) {
      const cell = this.cells.get(key)!;
      if (cell.after > now || !this.inView(key, view)) continue;
      this.plan(key, cell, now);
      this.stale.delete(key);
      changed = true;
      if (performance.now() > until) break;
    }
    return changed;
  }

  private inView(key: number, view: Bounds): boolean {
    const x = (key % this.wide) * SQUARE;
    const y = Math.floor(key / this.wide) * SQUARE;
    return (
      x < view.maxX &&
      y < view.maxY &&
      x + SQUARE > view.minX &&
      y + SQUARE > view.minY
    );
  }

  /** The squares in view that hold anything. */
  *inside(view: Bounds): Generator<[number, Square]> {
    const now = this.now();
    for (const [key, cell] of this.cells) {
      if (cell.version === 0 || !this.inView(key, view)) continue;
      if (cell.clear > 0 && now > cell.clear) {
        cell.clear = 0;
        cell.standing = cell.standing.filter((p) => p.gone === 0);
        cell.patches = cell.patches.filter((p) => p.gone === 0);
        cell.version++;
      }
      yield [key, cell];
    }
  }

  private plan(key: number, cell: Cell, now: number): void {
    const x = (key % this.wide) * SQUARE;
    const y = Math.floor(key / this.wide) * SQUARE;
    const around: Site[] = [];
    for (const s of this.sites.values()) {
      if (
        s.x > x - REACH * 2 &&
        s.y > y - REACH * 2 &&
        s.x < x + SQUARE + REACH * 2 &&
        s.y < y + SQUARE + REACH * 2
      ) {
        around.push(s);
      }
    }
    around.sort((a, b) => a.id - b.id);
    const area = { x: x * PX, y: y * PX, w: SQUARE * PX, h: SQUARE * PX };
    const survey = surveyOf(this.land, around, area, beforeOf(cell));
    // The middle first. What has to make room sinks just before, and its
    // ground stays until the new one covers it.
    const rebuilt = cell.standing.length > 0 ? SINKS * 0.6 : 0;
    const born = (turn: number) =>
      cell.planned ? now + rebuilt + turn * PACE : LONG_AGO;
    const goes = (turn: number) => now + turn * PACE;
    const covered = (turn: number) => born(turn) + 0.6;
    cell.standing = renew(
      cell.standing,
      survey.standing,
      standingKey,
      born,
      goes,
      now,
    );
    cell.patches = renew(
      cell.patches,
      survey.patches,
      patchKey,
      born,
      covered,
      now,
    );
    let last = 0;
    for (const p of cell.standing) last = Math.max(last, p.gone);
    for (const p of cell.patches) last = Math.max(last, p.gone);
    cell.clear = last > 0 ? last + SINKS : 0;
    cell.standing.sort((a, b) => a.what.y - b.what.y || a.what.x - b.what.x);
    cell.planned = true;
    cell.stale = false;
    cell.version++;
  }
}

export interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** The whole plan of an area (quarter tiles) for the buildings around it. */
export function surveyOf(
  land: Land,
  around: readonly Site[],
  area: Rect,
  before?: Before,
): Survey {
  const survey = new Survey(land, before);
  const cities = around.filter((s) => s.type === CITY);
  const of: Hill[] = hills(cities);
  for (const s of around) survey.core(s);
  buildTowns(survey, area, of);
  return survey;
}

const standingKey = (s: Standing): string => `${s.picture.index},${s.x},${s.y}`;
const patchKey = (p: Patch): string => `${p.kind},${p.x},${p.y},${p.w},${p.h}`;

function beforeOf(cell: Square): Before {
  const stood = new Set<string>();
  for (const p of cell.standing)
    if (p.gone === 0) stood.add(standingKey(p.what));
  const towns = new Map<string, number>();
  for (const { what, gone } of cell.patches) {
    if (gone === 0) towns.set(`${what.x},${what.y}`, what.owner);
  }
  return {
    standing: (s) => stood.has(standingKey(s)),
    townAt: (x, y) => towns.get(`${x},${y}`) ?? 0,
  };
}

/** What stays keeps its age; what is new is born; what is over sinks. */
function renew<T extends { turn: number }>(
  before: readonly Placed<T>[],
  after: readonly T[],
  keyOf: (t: T) => string,
  born: (turn: number) => number,
  goes: (turn: number) => number,
  now: number,
): Placed<T>[] {
  const old = new Map<string, Placed<T>>();
  for (const p of before) if (p.gone === 0) old.set(keyOf(p.what), p);
  const out: Placed<T>[] = [];
  for (const what of after) {
    const key = keyOf(what);
    const kept = old.get(key);
    if (kept !== undefined) {
      old.delete(key);
      out.push({ ...kept, what });
    } else {
      out.push({ what, born: born(what.turn), gone: 0 });
    }
  }
  // The old ground lies under the new one.
  const going: Placed<T>[] = [];
  for (const p of before) if (p.gone > 0 && now - p.gone < SINKS) going.push(p);
  for (const p of old.values()) {
    if (p.born < now) going.push({ ...p, gone: goes(p.what.turn) });
  }
  out.unshift(...going);
  return out;
}
