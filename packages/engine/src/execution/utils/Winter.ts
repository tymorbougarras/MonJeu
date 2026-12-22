import { TileRef } from "@sovnation/engine-api/game/GameMap";
import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import { isIce, SEASON_STEP } from "@sovnation/engine-lib/game/Seasons";
import { Game, Player } from "../../game/Game";
import { waterClearOf } from "./Seamanship";

/**
 * SovNation: captains know the calendar. A ship on station leaves waters that
 * are about to freeze for the nearest that stay open, keeps there for the
 * winter, and goes back to its station at the thaw. Only what surprises them
 * catches ships in the ice: a cold wave, a chase too far north, a port they
 * mend in.
 *
 * Two kinds of ship break the ice. An aircraft carrier goes through as fast
 * as in open water, and leaves a wide channel behind it. A warship grinds its
 * way, three times slower than a carrier, through a channel of its own width:
 * only where it is sent across the ice, or to get out of it. The channels stay
 * open to every ship until the thaw.
 */

/** A warship in the ice: ticks per tile (a carrier takes 2 everywhere). */
export const WARSHIP_ICE_TICKS = 6;
/** A carrier breaks the ice this far around it (tiles). */
export const CARRIER_ICE_RADIUS = 3;
/** A warship caught in the ice looks this far for open water (tiles). */
const WAY_OUT_REACH = 400;

/** Whether only the ice keeps a ship at `here` from `there`. */
export function cutOffByIce(mg: Game, here: TileRef, there: TileRef): boolean {
  if (!mg.config().seasons()) return false;
  const sea = mg.getWaterComponent(here);
  if (sea !== null && mg.hasWaterComponent(there, sea)) return false;
  return mg.joinedInSummer(here, there);
}

/** Whether only the ice keeps a ship at `here` from a coast of `player`'s. */
export function homeBehindIce(
  mg: Game,
  player: Player,
  here: TileRef,
): boolean {
  if (!mg.config().seasons()) return false;
  for (const tile of player.borderTiles()) {
    if (mg.isShore(tile) && cutOffByIce(mg, here, tile)) return true;
  }
  return false;
}

/**
 * A ship that breaks the ice goes from `here` to `to`, the tile beside it.
 * Whether there was any.
 */
export function breakTheWay(
  mg: Game,
  here: TileRef,
  to: TileRef,
  radius: number,
  by: UnitType,
): boolean {
  if (!mg.config().seasons()) return false;
  let broke = mg.breakIce(to, radius, by);
  // No boat squeezes through the corner between two holes.
  if (mg.x(here) !== mg.x(to) && mg.y(here) !== mg.y(to)) {
    const corner = mg.ref(mg.x(here), mg.y(to));
    if (mg.breakIce(corner, radius, by)) broke = true;
  }
  return broke;
}

/** The closest open water by sea from the ice around `here`, or null. */
export function wayOutOfIce(mg: Game, here: TileRef): TileRef | null {
  return mg.openWaterBeyondIce(here, WAY_OUT_REACH, (t) => freezesSoon(mg, t));
}

/** They leave this long before the ice comes (ticks, 50 s). */
export const FREEZE_LEAD_TICKS = 2 * SEASON_STEP;

/** Whether the water at `tile` is closed to ships, or soon freezes. */
export function freezesSoon(mg: Game, tile: TileRef): boolean {
  // Broken, it stays open: it freezes again next winter only.
  if (mg.isBrokenIce(tile)) return false;
  if (mg.isClosedWater(tile)) return true;
  const later = mg.config().seasonAt(mg.ticks() + FREEZE_LEAD_TICKS);
  return later !== null && isIce(mg.map(), tile, later);
}

/** How far apart it looks at the water of a route (tiles). */
const ROUTE_LOOK_TILES = 16;

/**
 * Whether the ice will be there first: a ship that leaves now and makes a
 * tile a tick would find its way shut somewhere along `route`.
 */
export function routeWillFreeze(mg: Game, route: ArrayLike<TileRef>): boolean {
  if (!mg.config().seasons()) return false;
  const last = route.length - 1;
  for (let i = 0; i <= last; i += ROUTE_LOOK_TILES) {
    const tile = route[i];
    const then = mg.config().seasonAt(mg.ticks() + i + SEASON_STEP);
    if (then !== null && isIce(mg.map(), tile, then) && !mg.isBrokenIce(tile)) {
      return true;
    }
  }
  return last >= 0 && portFreezesSoon(mg, route[last]);
}

/** Whether the water before the port at `tile` is closed, or soon freezes. */
export function portFreezesSoon(mg: Game, tile: TileRef): boolean {
  return mg.neighbors(tile).every((t) => !mg.isWater(t) || freezesSoon(mg, t));
}

/**
 * Where a ship at `here` keeps station for now: `station` itself, or the
 * water closest to it that stays open and that the ship can reach. `here`
 * when there is none: it lies still.
 */
export function winterStation(
  mg: Game,
  here: TileRef,
  station: TileRef,
): TileRef {
  if (!mg.config().seasons()) return station;
  const sea = mg.getWaterComponent(here);
  if (sea === null) return here;
  if (mg.hasWaterComponent(station, sea) && !freezesSoon(mg, station)) {
    return station;
  }
  const frozen = (tile: TileRef) => freezesSoon(mg, tile);
  const near = waterClearOf(mg, station, sea, frozen);
  if (near !== null) return near;
  return frozen(here) ? (waterClearOf(mg, here, sea, frozen) ?? here) : here;
}
