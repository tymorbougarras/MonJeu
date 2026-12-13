import { TileRef } from "@sovnation/engine-api/game/GameMap";
import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import {
  CARGO_GOLD_SHARE,
  CARRIER_AIR_ZONE,
  CARRIER_FIGHTERS,
} from "@sovnation/engine-lib/game/Balance";
import { Game, Player, Unit } from "../../game/Game";

/**
 * SovNation air power: the numbers in one place.
 *
 * Planes fly in straight lines over anything (sea, mountains, ice), which
 * is what makes them the answer to terrain that troops can barely cross.
 * Distances are in tiles, speeds in tiles per tick (10 ticks = 1 s).
 */

/** Fighters a carrier keeps in the air. Airports have none. */
export { CARRIER_AIR_ZONE, CARRIER_FIGHTERS };
/** Ticks between two fighter launches from the same carrier. */
export const FIGHTER_RESPAWN_TICKS = 120;
/** A fighter never strays farther than this from its carrier. */
export const FIGHTER_ZONE = CARRIER_AIR_ZONE;
/** It patrols waypoints within this distance of its carrier. */
export const FIGHTER_PATROL_RADIUS = 45;
/** Hostile planes this close to the carrier are shot down. */
export const FIGHTER_INTERCEPT_RADIUS = 80;
export const FIGHTER_SPEED = 3;
/** Within this distance, a fighter engages its target. */
export const FIGHTER_ENGAGE_DIST = 2;
/** A fighter drops its bomb on a ship from this close (tiles). */
export const FIGHTER_BOMB_DIST = 5;

export const CARGO_PLANE_SPEED = 2;
/** Cargo planes pay this share of a trade ship's gold (see Balance). */
export { CARGO_GOLD_SHARE };

/** Farthest an airlift can drop troops from its airport or carrier. */
export const AIRLIFT_RANGE = 350;
export const AIRLIFT_SPEED = 1.5;
/** Most troops one transport plane carries, per airport level. */
export const AIRLIFT_TROOPS_PER_LEVEL = 20_000;
/** An airlift seizes the land this close (tiles) to its drop point at once. */
export const AIRDROP_RADIUS = 4;
/** Share of an airlift's troops that digs in on the drop zone to hold it. */
export const AIRDROP_HOLD = 0.35;
/** Most troops one transport plane carries from a carrier. */
export const CARRIER_AIRLIFT_TROOPS = 25_000;

/** A carrier moves one tile every this many ticks (warships: every tick). */
export const CARRIER_TICKS_PER_TILE = 2;

export const AIR_UNITS = [
  UnitType.CargoPlane,
  UnitType.TransportPlane,
  UnitType.FighterJet,
] as const;

/** Whether `a`'s fighters shoot at `b`'s planes. */
export function isHostile(a: Player, b: Player): boolean {
  return a !== b && !a.isFriendly(b) && !a.isOnSameTeam(b);
}

/** An airport or carrier that can launch planes. */
export function isAirBase(unit: Unit): boolean {
  return (
    unit.isActive() &&
    !unit.isUnderConstruction() &&
    (unit.type() === UnitType.Airport ||
      unit.type() === UnitType.AircraftCarrier)
  );
}

/** Most troops a transport plane from `base` carries. */
export function airliftCapacity(base: Unit): number {
  return base.type() === UnitType.AircraftCarrier
    ? CARRIER_AIRLIFT_TROOPS
    : AIRLIFT_TROOPS_PER_LEVEL * base.level();
}

/**
 * The owner's air base nearest `tile` within AIRLIFT_RANGE, or null.
 * Ties go to the lower unit id, so every client picks the same one.
 */
export function nearestAirBase(
  mg: Game,
  owner: Player,
  tile: TileRef,
): Unit | null {
  let best: Unit | null = null;
  let bestD = AIRLIFT_RANGE * AIRLIFT_RANGE + 1;
  for (const base of owner.units(UnitType.Airport, UnitType.AircraftCarrier)) {
    if (!isAirBase(base)) continue;
    const d = mg.euclideanDistSquared(base.tile(), tile);
    if (d < bestD || (d === bestD && best !== null && base.id() < best.id())) {
      best = base;
      bestD = d;
    }
  }
  return best;
}

/**
 * A straight flight at sub-tile precision. The unit's tile is the rounded
 * position; the fractional part lives here (and in snapshots).
 */
export class Flight {
  constructor(
    public x: number,
    public y: number,
  ) {}

  static from(mg: Game, tile: TileRef): Flight {
    return new Flight(mg.x(tile), mg.y(tile));
  }

  /** Moves up to `speed` toward (tx, ty); true once there. */
  stepToward(tx: number, ty: number, speed: number): boolean {
    const dx = tx - this.x;
    const dy = ty - this.y;
    const d2 = dx * dx + dy * dy;
    if (d2 <= speed * speed) {
      this.x = tx;
      this.y = ty;
      return true;
    }
    // Math.sqrt is exactly rounded (IEEE 754), so it is deterministic.
    const d = Math.sqrt(d2);
    this.x += (dx / d) * speed;
    this.y += (dy / d) * speed;
    return false;
  }

  tile(mg: Game): TileRef {
    const x = Math.min(mg.width() - 1, Math.max(0, Math.round(this.x)));
    const y = Math.min(mg.height() - 1, Math.max(0, Math.round(this.y)));
    return mg.ref(x, y);
  }
}
