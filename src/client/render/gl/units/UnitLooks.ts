/**
 * What each unit looks like on the map: how big it is drawn at every zoom,
 * and which way it points. Shared by the pass that draws the units and by the
 * effects, whose foam and fire must leave from the right end of them.
 */

import {
  UT_AIRCRAFT_CARRIER,
  UT_ARMY,
  UT_ATOM_BOMB,
  UT_BOMBER,
  UT_CARGO_PLANE,
  UT_CRUISE_MISSILE,
  UT_EMP_MISSILE,
  UT_FIGHTER_JET,
  UT_HYDROGEN_BOMB,
  UT_MIRV,
  UT_MIRV_WARHEAD,
  UT_SAM_MISSILE,
  UT_SHELL,
  UT_SUBMARINE,
  UT_TRADE_SHIP,
  UT_TRANSPORT,
  UT_TRANSPORT_PLANE,
  UT_WARSHIP,
} from "../../types";
import defaults from "../render-settings.json";

/**
 * One entry per atlas column, in the order of unit_models.py's MODELS:
 * its size (times settings.unit.unitSize tiles), the least it may measure on
 * screen (CSS pixels), its height above the ground in its own lengths (how far
 * its shadow falls) and the size of its medal (0: none).
 *
 * Hundreds of them share the map late in a game, so none may be large. Traffic
 * and troop boats are specks from afar; what fights wears a medal there, small
 * and plain, the carrier's always the largest.
 */
interface Look {
  size: number;
  least: number;
  lift: number;
  medal: number;
}

const look = (size: number, least: number, lift: number, medal = 0): Look => ({
  size,
  least,
  lift,
  medal,
});

/** In the place of a medal: the study view leaves it out, for it only trades
 *  or is gone in a moment. */
const PASSING = -1;

/** TrainEngine/TrainCarriage/TrainCarriageLoaded are synthetic names: Train
 *  is resolved in updateUnits() via trainType + loaded fields. */
export const UNIT_LOOKS = {
  [UT_TRANSPORT]: look(0.6, 7, 0.1),
  [UT_TRADE_SHIP]: look(0.52, 5.5, 0.1, PASSING),
  [UT_WARSHIP]: look(1.15, 14, 0.1, 1),
  [UT_AIRCRAFT_CARRIER]: look(1.9, 24, 0.08, 1.3),
  [UT_SUBMARINE]: look(0.95, 13, 0.05, 1),
  [UT_CARGO_PLANE]: look(0.45, 5.5, 0.9, PASSING),
  [UT_FIGHTER_JET]: look(0.48, 7, 0.9),
  [UT_BOMBER]: look(0.95, 13, 0.8, 1),
  [UT_TRANSPORT_PLANE]: look(0.95, 13, 0.8, 1),
  [UT_ATOM_BOMB]: look(0.75, 13, 1.3),
  [UT_HYDROGEN_BOMB]: look(1.1, 18, 1.1),
  [UT_MIRV]: look(1.3, 22, 1),
  [UT_CRUISE_MISSILE]: look(0.55, 10, 0.5),
  [UT_EMP_MISSILE]: look(0.6, 11, 0.7),
  [UT_SAM_MISSILE]: look(0.5, 7, 1.2),
  [UT_SHELL]: look(0.8, 8, 0.6, PASSING),
  [UT_MIRV_WARHEAD]: look(0.36, 6, 1.5),
  [UT_ARMY]: look(1, 16, 0.08),
  TrainEngine: look(0.42, 5, 0.08, PASSING),
  TrainCarriage: look(0.42, 5, 0.08, PASSING),
  TrainCarriageLoaded: look(0.42, 5, 0.08, PASSING),
} as const satisfies Record<string, Look>;

/** Tiles a unit of size 1 measures. */
const UNIT_SIZE = defaults.unit.unitSize;

/** Length and width of the picture in its cell, where they aren't the usual
 *  ones (unit_atlas.py): a bomber is all wings, a bomb leaves room for its
 *  flame. */
const USUAL = [0.95, 0.25] as const;
const SHARES: Readonly<Record<string, readonly [number, number]>> = {
  [UT_AIRCRAFT_CARRIER]: [0.98, 0.36],
  [UT_BOMBER]: [0.59, 0.97],
  [UT_TRANSPORT_PLANE]: [0.95, 0.97],
  [UT_CARGO_PLANE]: [0.92, 0.91],
  [UT_FIGHTER_JET]: [0.94, 0.78],
  [UT_ATOM_BOMB]: [0.8, 0.41],
  [UT_HYDROGEN_BOMB]: [0.94, 0.5],
  [UT_MIRV]: [1, 0.59],
  [UT_CRUISE_MISSILE]: [0.91, 0.53],
  [UT_EMP_MISSILE]: [0.92, 0.42],
};

export interface Drawn {
  /** Tiles, from end to end. */
  length: number;
  /** Tiles, across. */
  width: number;
}

/** How big a unit is drawn, `zoom` CSS pixels a tile. */
export function drawnSize(type: string, zoom: number): Drawn {
  const l = (UNIT_LOOKS as Readonly<Record<string, Look>>)[type];
  if (l === undefined) return { length: 2, width: 1 };
  const side = Math.max(UNIT_SIZE * l.size, l.least / Math.max(zoom, 1e-4));
  const [length, width] = SHARES[type] ?? USUAL;
  return { length: side * length, width: side * width };
}

const TAU = Math.PI * 2;

/** Eases a unit's heading toward its last step. Without a previous heading
 *  it takes the step's direction at once (0 = east when it has not moved). */
export function smoothHeading(
  prev: number | undefined,
  lastPos: number,
  pos: number,
  mapW: number,
): number {
  if (lastPos === pos) return prev ?? 0;
  const lx = lastPos % mapW;
  const dx = (pos % mapW) - lx;
  const dy = (pos - (pos % mapW)) / mapW - (lastPos - lx) / mapW;
  const target = Math.atan2(dy, dx);
  if (prev === undefined) return target;
  let diff = target - prev;
  diff -= Math.round(diff / TAU) * TAU;
  return prev + diff * 0.45;
}

/** A heading as one byte: 0..255 maps to one full turn. */
export function headingByte(heading: number): number {
  const turns = heading / TAU;
  return Math.round((turns - Math.floor(turns)) * 256) & 255;
}
