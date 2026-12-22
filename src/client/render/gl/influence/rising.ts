/**
 * rising — the land a guerrilla rises on: its hideouts, spread over it, and
 * in which order the land around each goes over to it. Counted once, as the
 * guerrilla begins.
 */

import type { InfluenceVisual } from "../../types";
import { dice } from "../places/Dice";
import type { Area } from "./InfluenceBoard";

export interface Hideout {
  x: number;
  y: number;
  /** Soldiers chased them off it. */
  lost?: boolean;
}

export interface Rising {
  /** Tiles it spans, ends left out. */
  area: Area;
  /** One byte a tile of the area, row after row: 0 where nobody rises, else
   *  when that tile goes over, from 1 to 255. */
  order: Uint8Array;
  hideouts: Hideout[];
}

/** Tiles between two hideouts, and how many there are. */
const APART = 11;
const FEWEST = 2;
const MOST = 9;
/** Tiles of land for each of them. */
const LAND_EACH = 190;
/** How much later than its distance says a tile may go over. */
const UNEVEN = 0.22;

/** Seconds a guerrilla takes to show at its start, and to go at its end. */
export const RISES_IN = 3;
export const FADES_IN = 2.5;

export function risingOf(
  tiles: readonly number[],
  mapW: number,
  id: number,
): Rising | null {
  if (tiles.length === 0) return null;
  const at = (t: number) => [t % mapW, Math.floor(t / mapW)] as const;
  const area = { minX: Infinity, minY: Infinity, maxX: 0, maxY: 0 };
  for (const t of tiles) {
    const [x, y] = at(t);
    area.minX = Math.min(area.minX, x);
    area.minY = Math.min(area.minY, y);
    area.maxX = Math.max(area.maxX, x + 1);
    area.maxY = Math.max(area.maxY, y + 1);
  }
  const land = new Set(tiles);
  const inside = (t: number) =>
    [1, -1, mapW, -mapW].every((d) => land.has(t + d) && land.has(t + 2 * d));
  // Drawn by lot, those with their own land all around them first.
  const lots = [...tiles]
    .map((t) => ({ t, lot: dice(t, id) + (inside(t) ? 0 : 1) }))
    .sort((a, b) => a.lot - b.lot || a.t - b.t);
  const wanted = Math.min(
    MOST,
    Math.max(FEWEST, Math.round(tiles.length / LAND_EACH)),
  );
  const hideouts: Hideout[] = [];
  for (const { t } of lots) {
    const [x, y] = at(t);
    if (hideouts.every((h) => Math.hypot(h.x - x, h.y - y) >= APART)) {
      hideouts.push({ x, y });
      if (hideouts.length === wanted) break;
    }
  }
  const wide = area.maxX - area.minX;
  const order = new Uint8Array(wide * (area.maxY - area.minY));
  const far = tiles.map((t) => {
    const [x, y] = at(t);
    return Math.min(...hideouts.map((h) => Math.hypot(h.x - x, h.y - y)));
  });
  const furthest = Math.max(1, ...far.map((d) => Math.min(d, 60)));
  tiles.forEach((t, i) => {
    const [x, y] = at(t);
    const late = (far[i] / furthest + UNEVEN * dice(x >> 1, y >> 1)) / 1.22;
    const row = (y - area.minY) * wide;
    order[row + x - area.minX] = 1 + Math.round(Math.min(1, late) * 254);
  });
  return { area, order, hideouts };
}

/** The same once only `tiles` are left of it. */
export function withoutLost(
  { area, order, hideouts }: Rising,
  tiles: readonly number[],
  mapW: number,
): Rising {
  const wide = area.maxX - area.minX;
  const placeOf = (x: number, y: number) =>
    (y - area.minY) * wide + x - area.minX;
  const left = new Uint8Array(order.length);
  for (const t of tiles) {
    const i = placeOf(t % mapW, Math.floor(t / mapW));
    left[i] = order[i];
  }
  return {
    area,
    order: left,
    hideouts: hideouts.map((h) =>
      left[placeOf(h.x, h.y)] === 0 ? { ...h, lost: true } : h,
    ),
  };
}

/** How far it has spread, 0..1 and a bit, and how much of it is left once it
 *  is over, at `now` seconds of the game. */
export function spreadAt(
  v: InfluenceVisual,
  from: number,
  to: number,
  now: number,
): { spread: number; left: number } {
  const shows = Math.min(1, Math.max(0, (now - from) / RISES_IN));
  const left = v.endedTick === null ? 1 : 1 - Math.max(0, now - to) / FADES_IN;
  // By the time that went by: where they still stand, nothing holds them up.
  const whole = Math.max(1, (v.endTick - v.startTick) / 10);
  const gone = Math.min(1, Math.max(0, Math.min(now, to) - from) / whole);
  return {
    spread: shows * (0.34 + 0.86 * gone),
    left: Math.min(1, Math.max(0, left)),
  };
}
