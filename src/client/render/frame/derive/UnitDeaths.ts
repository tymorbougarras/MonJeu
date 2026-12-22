/**
 * How a unit left the map. The engine says that it is gone, not whether it
 * was sunk, shot down or simply arrived; the effects need to know.
 */

import type { DeadUnitFx } from "../../types";
import {
  NUKE_MAGNITUDES,
  UT_AIRCRAFT_CARRIER,
  UT_BOMBER,
  UT_FIGHTER_JET,
  UT_SUBMARINE,
  UT_TRADE_SHIP,
  UT_TRANSPORT,
  UT_TRANSPORT_PLANE,
  UT_WARSHIP,
} from "../../types";

/** Never taken off the map any other way than by a loss. */
const ONLY_LOST: ReadonlySet<string> = new Set([
  UT_WARSHIP,
  UT_AIRCRAFT_CARRIER,
  UT_SUBMARINE,
  UT_FIGHTER_JET,
  UT_BOMBER,
]);

/** These land and disappear: lost only when they stop short of there. */
const LOST_ON_THE_WAY: ReadonlySet<string> = new Set([
  UT_TRANSPORT,
  UT_TRANSPORT_PLANE,
]);

/** Within this many tiles of where it was going, it had arrived. */
const ARRIVED = 4;

export interface LastSeen {
  lastPos: number;
  targetTile?: number | null;
}

/** Fills in `fell`, `heading` and `overLand`. */
export function describeDeath(
  dead: DeadUnitFx,
  seen: LastSeen,
  mapW: number,
  isLand: (tile: number) => boolean,
): void {
  const { pos, unitType } = dead;
  const x = pos % mapW;
  const y = (pos - x) / mapW;
  if (ONLY_LOST.has(unitType)) {
    dead.fell = true;
  } else if (LOST_ON_THE_WAY.has(unitType)) {
    const to = seen.targetTile;
    if (to !== null && to !== undefined) {
      const tx = to % mapW;
      dead.fell = Math.hypot(tx - x, (to - tx) / mapW - y) > ARRIVED;
    }
  }
  if (seen.lastPos !== pos) {
    const lx = seen.lastPos % mapW;
    dead.heading = Math.atan2(y - (seen.lastPos - lx) / mapW, x - lx);
  }
  dead.overLand = isLand(pos);
}

/** Ships under a bomb that fell this very tick went down with it. */
export function sunkByBombs(dead: readonly DeadUnitFx[], mapW: number): void {
  const bombs = dead.filter(
    (d) => d.reachedTarget && NUKE_MAGNITUDES[d.unitType] !== undefined,
  );
  if (bombs.length === 0) return;
  for (const d of dead) {
    if (d.unitType !== UT_TRADE_SHIP && d.unitType !== UT_TRANSPORT) continue;
    const x = d.pos % mapW;
    const y = (d.pos - x) / mapW;
    if (d.fell === true) continue;
    d.fell = bombs.some((b) => {
      const bx = b.pos % mapW;
      return (
        Math.hypot(bx - x, (b.pos - bx) / mapW - y) <=
        NUKE_MAGNITUDES[b.unitType]!.outer
      );
    });
  }
}
