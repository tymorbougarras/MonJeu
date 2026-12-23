/**
 * Pins — where the icon of each building hangs: beside all that the building
 * has on the map, its houses and its hangars too, never on any of it, nor on
 * what belongs to others. Always on the same side, just under it, unless that
 * is far off and there is room close by above: then it stands on top. It moves
 * off as the building grows (StructurePass.ts draws it).
 */

import { PX } from "./PlaceAtlas";
import {
  type Bundle,
  bundleOf,
  type Claim,
  Claims,
  Held,
  isLandmark,
  overlap,
  type Rect,
  type Spot,
} from "./Plan";

/** The point an icon hangs from, tiles from the middle of its building's tile:
 *  under it, or above it when `y` is below 0, and the icon stands on it. */
export interface Hang {
  x: number;
  y: number;
}

/** Pixels under the feet of a building; in tiles, on dry land (Plan.ts). */
const UNDER = 3;
export const HANG: Readonly<Hang> = {
  x: 0,
  y: Math.fround((7 + UNDER) / PX),
};

/** Room for an icon from the zoom on that houses show (Town.ts), and a smaller
 *  one, for the heart of a great city; pixels. */
const ROOMS = [36, 24];
/** Farther from its building than that, nobody would know whose it is. */
const FAR = 16 * PX;
/** ...and than that, nobody sees it at a glance. */
const CLOSE = 4 * PX;
/** How much nearer it has to be to stand above instead. */
const BETTER = 2.5;
/** ...and how much drier, 0 to 1, where ships come and go. */
const DRIER = 0.2;
/** Clear ground between the two. */
const GAP = 1;
/** Roofs reach that far up over the ground they claim, at most, and that far
 *  over the ground of a building of the game. */
const ROOFS = 60;
const RISES = 10;

/** What of a claim shows, its roofs too; null for what an icon may cover. */
function shows(c: Claim): Rect | null {
  const { held, bundle } = c;
  if (held !== Held.House && held !== Held.Part && held !== Held.Core) {
    return null;
  }
  // The ground of a building is claimed without it.
  let top = held === Held.Core && !isLandmark(c) ? c.y - RISES : c.y;
  for (const { x, y, picture: p } of bundle.things) {
    if (x > c.x && x < c.x + c.w) top = Math.min(top, y - p.foot[1]);
  }
  return { x: c.x, y: top, w: c.w, h: c.y + c.h - top };
}

/** The nearest free place for `room` from `y` on, down or up. */
function slide(things: readonly Rect[], room: Rect, way: 1 | -1): number {
  let { y } = room;
  for (let moved = true; moved;) {
    moved = false;
    for (const t of things) {
      if (!overlap(t, { ...room, y })) continue;
      y = way === 1 ? t.y + t.h + GAP : t.y - room.h - GAP;
      moved = true;
    }
  }
  return y;
}

export class Pins {
  /** Counts the changes. */
  version = 0;
  /** The room each of them has, by building, who has which, and where each
   *  hangs. */
  private readonly rooms = new Map<number, Claim>();
  private readonly held = new Claims();
  private readonly hangs = new Map<number, Hang>();

  constructor(private readonly claims: Claims) {}

  get(id: number): Readonly<Hang> {
    return this.hangs.get(id) ?? HANG;
  }

  forget(id: number): void {
    this.leave(id);
    if (this.hangs.delete(id)) this.version++;
  }

  /** The buildings whose icon in there hangs over something by now, but for
   *  what is their own. */
  covering(around: Rect): number[] {
    const out: number[] = [];
    for (const room of new Set(this.held.hits(around))) {
      const { site } = room.bundle;
      const own = (c: Claim) => c.bundle.site === site;
      if (this.built(room, own).length > 0) out.push(site);
    }
    return out;
  }

  /**
   * `tile`: the middle of the building's own; `tall`: how high its picture is;
   * `ground`: what it stands on, its own plaza, where the icon hangs when
   * nothing else is in the way. All in pixels. `wet`: the share of a place
   * that ships need; the icon keeps off it, on top of the building if need be.
   */
  put(
    id: number,
    tile: { x: number; y: number },
    { x, y }: Spot,
    tall: number,
    ground: Bundle,
    wet?: (room: Rect) => number,
  ): void {
    this.leave(id);
    for (const wide of ROOMS) {
      const room = { x: x - wide / 2, y: y + UNDER, w: wide, h: wide };
      const top = { ...room, y: y - tall - GAP - wide };
      if (wet !== undefined && wet(top) + DRIER < wet(room)) {
        const high = this.above(top, ground);
        if (top.y - high <= CLOSE) {
          this.set(id, { ...room, y: high }, tile, true);
          return;
        }
      }
      if (this.inTheWay(room, ground).length === 0) {
        this.set(id, room, tile, false);
        return;
      }
      const reach = FAR + 2 * wide;
      const under = this.inTheWay({ ...room, h: reach }, ground);
      const low = slide(under, room, 1);
      if (low - y > tall * BETTER) {
        const high = this.above(top, ground);
        const up = y - (high + wide);
        if (up <= FAR && up * BETTER < low - y) {
          this.set(id, { ...room, y: high }, tile, true);
          return;
        }
      }
      if (low - y > FAR) continue;
      this.set(id, { ...room, y: low }, tile, false);
      return;
    }
    // In the midst of it all: at its feet, at least.
    const w = ROOMS[1];
    this.set(id, { x: x - w / 2, y: y + UNDER, w, h: w }, tile, false);
  }

  /** Where a room that starts at `top` finds a place, going up. */
  private above(top: Rect, ground: Bundle): number {
    const reach = FAR + 2 * top.h;
    const sky = { ...top, y: top.y + top.h - reach, h: reach };
    return slide(this.inTheWay(sky, ground), top, -1);
  }

  private set(
    id: number,
    room: Rect,
    tile: { x: number; y: number },
    above: boolean,
  ): void {
    const claim = { ...room, held: Held.Part, bundle: bundleOf(id) };
    this.rooms.set(id, claim);
    this.held.add(claim);
    // As the graphics card holds them: what has not moved is the same.
    const hang = {
      x: Math.fround((room.x + room.w / 2 - tile.x) / PX),
      y: Math.fround(((above ? room.y + room.h : room.y) - tile.y) / PX),
    };
    const was = this.hangs.get(id);
    if (was?.x === hang.x && was.y === hang.y) return;
    this.hangs.set(id, hang);
    this.version++;
  }

  private leave(id: number): void {
    const room = this.rooms.get(id);
    if (room !== undefined) this.held.remove(room);
    this.rooms.delete(id);
  }

  /** What shows in there that people have built; nothing that is `own`. */
  private built(room: Rect, own: (c: Claim) => boolean): Rect[] {
    const out: Rect[] = [];
    // The roofs of what stands further down reach into it.
    const down = { ...room, h: room.h + ROOFS };
    for (const c of new Set(this.claims.hits(down))) {
      const seen = own(c) ? null : shows(c);
      if (seen !== null && overlap(seen, room)) out.push(seen);
    }
    return out;
  }

  /** The same, for the icon of the building on that ground, and the others'
   *  icons. */
  private inTheWay(room: Rect, ground: Bundle): Rect[] {
    const others = this.held.hits(room);
    return [...this.built(room, (c) => c.bundle === ground), ...others];
  }
}
