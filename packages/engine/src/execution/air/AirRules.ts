import { TileRef } from "@sovnation/engine-api/game/GameMap";
import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import {
  AIRLIFT_RANGE,
  AIRLIFT_TROOPS_PER_LEVEL,
  airliftCapacity,
  isAirBase,
  nearestAirBaseOf,
} from "@sovnation/engine-lib/game/Airlift";
import {
  CARGO_GOLD_SHARE,
  CARRIER_AIR_ZONE,
  CARRIER_FIGHTERS,
} from "@sovnation/engine-lib/game/Balance";
import { hangarSize } from "@sovnation/engine-lib/game/StrikeRules";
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
export const FIGHTER_RESPAWN_TICKS = 90;
/** A fighter never strays farther than this from its carrier. */
export const FIGHTER_ZONE = CARRIER_AIR_ZONE;
/** It patrols waypoints within this distance of its carrier. */
export const FIGHTER_PATROL_RADIUS = 45;
/** Hostile planes this close to the carrier are intercepted (was 80). */
export const FIGHTER_INTERCEPT_RADIUS = CARRIER_AIR_ZONE;
export const FIGHTER_SPEED = 3;
/** Within this distance, a fighter engages its target. */
export const FIGHTER_ENGAGE_DIST = 2;
/** A fighter drops its bomb on a ship from this close (tiles). */
export const FIGHTER_BOMB_DIST = 5;

export const CARGO_PLANE_SPEED = 2;
/** Cargo planes pay this share of a trade ship's gold (see Balance). */
export { CARGO_GOLD_SHARE };
export { AIRLIFT_RANGE, AIRLIFT_TROOPS_PER_LEVEL, airliftCapacity, isAirBase };

export const AIRLIFT_SPEED = 1.5;
/** An airlift seizes the land this close (tiles) to its drop point at once. */
export const AIRDROP_RADIUS = 4;
/** Share of an airlift's troops that digs in on the drop zone to hold it. */
export const AIRDROP_HOLD = 0.35;
/** A carrier moves one tile every this many ticks (warships: every tick). */
export const CARRIER_TICKS_PER_TILE = 2;

export const AIR_UNITS = [
  UnitType.CargoPlane,
  UnitType.TransportPlane,
  UnitType.FighterJet,
  UnitType.Bomber,
] as const;

/** Whether `a`'s fighters shoot at `b`'s planes. */
export function isHostile(a: Player, b: Player): boolean {
  return a !== b && !a.isPeacefulWith(b) && !a.isOnSameTeam(b);
}

/** The owner's air base nearest `tile` within AIRLIFT_RANGE, or null. */
export function nearestAirBase(
  mg: Game,
  owner: Player,
  tile: TileRef,
  /** Leaves out the bases that nothing takes off from in this weather. */
  shut: (tile: TileRef) => boolean = () => false,
): Unit | null {
  return nearestAirBaseOf(
    mg,
    owner
      .units(UnitType.Airport, UnitType.AircraftCarrier)
      .filter((b) => !shut(b.tile())),
    tile,
  );
}

/** Whether `bomber`'s base still stands and is still its owner's. */
export function isHome(bomber: Unit): boolean {
  const base = bomber.targetUnit();
  return (
    base !== undefined && base.isActive() && base.owner() === bomber.owner()
  );
}

/** The owner's airport or carrier nearest `tile` with room for a bomber. */
export function freeHangar(
  mg: Game,
  owner: Player,
  tile: TileRef,
): Unit | null {
  const taken = new Map<Unit, number>();
  for (const bomber of owner.units(UnitType.Bomber)) {
    const base = bomber.targetUnit();
    if (base !== undefined) taken.set(base, (taken.get(base) ?? 0) + 1);
  }
  let best: Unit | null = null;
  let bestD = Infinity;
  for (const base of owner.units(UnitType.Airport, UnitType.AircraftCarrier)) {
    if (!base.isActive() || base.isUnderConstruction()) continue;
    if ((taken.get(base) ?? 0) >= hangarSize(base)) continue;
    const d = mg.euclideanDistSquared(base.tile(), tile);
    if (d < bestD || (d === bestD && best !== null && base.id() < best.id())) {
      best = base;
      bestD = d;
    }
  }
  return best;
}

const WIDE_TURN = { cos: 0.9063077870366499, sin: 0.42261826174069944 }; // 25°
const TIGHT_TURN = { cos: 0.5, sin: 0.8660254037844386 }; // 60°
/** Farther than this from where it flies, a plane turns wide. */
const WIDE_TURN_DIST = 20;
/** Closer than this, it turns as it must. */
const TIGHT_TURN_DIST = 8;

/**
 * A flight at sub-tile precision. The unit's tile is the rounded
 * position; the fractional part lives here (and in snapshots).
 */
export class Flight {
  constructor(
    public x: number,
    public y: number,
    /** Which way it flies (a unit vector); 0, 0 before it has moved. */
    public hx = 0,
    public hy = 0,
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

  /**
   * SovNation: like stepToward, but it turns along a curve, as planes do,
   * instead of flying off backwards. It turns tighter as it gets close, so
   * it never circles what it flies to.
   */
  bankToward(tx: number, ty: number, speed: number): boolean {
    const dx = tx - this.x;
    const dy = ty - this.y;
    const d2 = dx * dx + dy * dy;
    if (d2 <= speed * speed) {
      this.x = tx;
      this.y = ty;
      return true;
    }
    const d = Math.sqrt(d2);
    const ux = dx / d;
    const uy = dy / d;
    const still = this.hx === 0 && this.hy === 0;
    if (still || d <= TIGHT_TURN_DIST) {
      this.hx = ux;
      this.hy = uy;
    } else {
      const { cos, sin } = d <= WIDE_TURN_DIST ? TIGHT_TURN : WIDE_TURN;
      if (this.hx * ux + this.hy * uy >= cos) {
        this.hx = ux;
        this.hy = uy;
      } else {
        const side = this.hx * uy - this.hy * ux < 0 ? -sin : sin;
        const hx = this.hx * cos - this.hy * side;
        const hy = this.hx * side + this.hy * cos;
        const h = Math.sqrt(hx * hx + hy * hy);
        this.hx = hx / h;
        this.hy = hy / h;
      }
    }
    this.x += this.hx * speed;
    this.y += this.hy * speed;
    return false;
  }

  tile(mg: Game): TileRef {
    const x = Math.min(mg.width() - 1, Math.max(0, Math.round(this.x)));
    const y = Math.min(mg.height() - 1, Math.max(0, Math.round(this.y)));
    return mg.ref(x, y);
  }
}
