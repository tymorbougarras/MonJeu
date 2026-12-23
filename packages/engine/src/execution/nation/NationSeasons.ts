import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import { Difficulty, UnitType } from "@sovnation/engine-api/game/GameTypes";
import { GROUND_RULES } from "@sovnation/engine-lib/game/Climate";
import { Monsoon, riversOf } from "@sovnation/engine-lib/game/Rivers";
import {
  isIce,
  seasonAt,
  YEAR_START_TICK,
  YEAR_TICKS,
} from "@sovnation/engine-lib/game/Seasons";
import {
  inWorldEvent,
  WORLD_EVENTS,
} from "@sovnation/engine-lib/game/WorldEvents";
import type { PseudoRandom } from "@sovnation/engine-lib/PseudoRandom";
import { bridges } from "../../game/Bridges";
import { underCoastalGuns } from "../../game/CoastalToll";
import type { Game, Player, Unit } from "../../game/Game";
import { worldEvents } from "../../game/WorldEventState";
import { WaterPathFinder } from "../../pathfinding/PathFinder";
import { CARRIER_TICKS_PER_TILE } from "../air/AirRules";
import { MoveWarshipExecution } from "../MoveWarshipExecution";
import { closestTwoTiles } from "../Util";
import {
  cutOffByIce,
  routeWillFreeze,
  WARSHIP_ICE_TICKS,
} from "../utils/Winter";

/**
 * SovNation: what the nations make of the seasons. All of them know where
 * nobody can walk today; the harder the game, the further ahead they read the
 * calendar. Captains need nothing from here: any ship keeps clear of the ice
 * by itself (utils/Winter.ts).
 *
 * All of it is worked out from the calendar and the map: nothing to save.
 */
interface SeasonDials {
  /** A war over ice or a dry river must have this long before it opens again (ticks) */
  crossingLead: number;
  /** Mud and snow count when it chooses whom to attack, and where */
  minds: boolean;
  /** No boat leaves for water about to freeze */
  boats: boolean;
  /** Nor into a storm */
  storms: boolean;
  /** Farms out of the floods, ports out of the ice, where there is a choice */
  sites: boolean;
  /** 1 in N decisions: a ship opens the ice before a coast it wants */
  openIceOdds: number;
}

const SEASON_DIALS: Record<Difficulty, SeasonDials> = {
  [Difficulty.Easy]: {
    crossingLead: 0,
    minds: false,
    boats: false,
    storms: false,
    sites: false,
    openIceOdds: 8,
  },
  [Difficulty.Medium]: {
    crossingLead: 300,
    minds: false,
    boats: true,
    storms: false,
    sites: true,
    openIceOdds: 4,
  },
  [Difficulty.Hard]: {
    crossingLead: 600,
    minds: true,
    boats: true,
    storms: true,
    sites: true,
    openIceOdds: 2,
  },
  [Difficulty.Impossible]: {
    crossingLead: 900,
    minds: true,
    boats: true,
    storms: true,
    sites: true,
    openIceOdds: 1,
  },
};

const dialsOf = (mg: Game) => SEASON_DIALS[mg.config().gameConfig().difficulty];

/**
 * Whether an attack from `ours` may take `theirs`, across the border from it:
 * no flood, fire or sandstorm on either, and time enough before the water
 * between the two opens again.
 */
export function isFrontOpen(mg: Game, ours: TileRef, theirs: TileRef): boolean {
  return (
    mg.closedGround(theirs) === null &&
    mg.closedGround(ours) === null &&
    crossingHolds(mg, ours, theirs)
  );
}

/** Whether an army still walks from bank to bank for as long as it wants;
 *  always true of two tiles side by side, or of a bridge. */
function crossingHolds(mg: Game, ours: TileRef, theirs: TileRef): boolean {
  const { crossingLead } = dialsOf(mg);
  const from = Math.min(ours, theirs);
  const to = Math.max(ours, theirs);
  const w = mg.width();
  if (crossingLead === 0 || to - from === 1 || to - from === w) return true;
  // A bridge stays, whatever the water under it does.
  if (bridges(mg).joins(ours, theirs)) return true;
  // Ways over the water are straight (FootWays.ts).
  const step = to - from < w ? 1 : w;
  if ((to - from) % step !== 0) return true;
  const then = mg.ticks() + crossingLead;
  const season = mg.config().seasonAt(then);
  if (season === null) return true;
  for (let t = from + step; t < to; t += step) {
    if (!mg.isWater(t) || !mg.isClosedWater(t)) return true;
    if (isIce(mg.map(), t, season)) continue;
    // Frost and drought out of season last as long as they rage.
    const lasts = worldEvents(mg).some(
      (e) =>
        WORLD_EVENTS[e.kind].water !== undefined &&
        e.endAt > then &&
        inWorldEvent(mg.map(), e, t, mg.ticks()),
    );
    if (!lasts) return false;
  }
  return true;
}

/** How many times slower an attack goes at `tile` today, as far as this
 *  difficulty minds. */
export function groundSlowness(mg: Game, tile: TileRef | null): number {
  if (tile === null || !dialsOf(mg).minds) return 1;
  const ground = mg.config().groundAt(mg.map(), tile, mg.ticks());
  return GROUND_RULES[ground].slow;
}

/** How far apart it looks at the sky over a route (tiles). */
const STORM_LOOK_TILES = 16;

/** Whether a boat that leaves now along `route` would meet the ice, or sail
 *  through a storm that drowns its men. */
export function isBadCrossing(mg: Game, route: ArrayLike<TileRef>): boolean {
  const dials = dialsOf(mg);
  if (dials.boats && routeWillFreeze(mg, route)) return true;
  if (!dials.storms) return false;
  const storms = worldEvents(mg).filter(
    (e) => WORLD_EVENTS[e.kind].transportLoss !== undefined,
  );
  if (storms.length === 0) return false;
  for (let i = 0; i < route.length; i += STORM_LOOK_TILES) {
    const then = mg.ticks() + i;
    if (storms.some((e) => inWorldEvent(mg.map(), e, route[i], then))) {
      return true;
    }
  }
  return false;
}

// The middle of the winter in the north and in the south, for good
const MIDWINTERS = [YEAR_TICKS, YEAR_TICKS * 1.5].map((day) =>
  seasonAt(day - YEAR_START_TICK),
);

/** What is left of the worth of a site for a port whose water freezes. */
const ICY_PORT = 0.4;

/** What a port is worth at `tile`, for the winters it will see: 1, or less. */
export function portWorth(mg: Game, tile: TileRef): number {
  if (!mg.config().seasons() || !dialsOf(mg).sites) return 1;
  const water = mg.neighbors(tile).filter((t) => mg.isWater(t));
  const freezes = MIDWINTERS.some((season) =>
    water.some((t) => isIce(mg.map(), t, season)),
  );
  return freezes ? ICY_PORT : 1;
}

/** Whether a monsoon comes there every year, and takes the harvest. */
export function drownsEveryYear(mg: Game, tile: TileRef): boolean {
  if (!mg.config().seasons() || !dialsOf(mg).sites) return false;
  const rivers = riversOf(mg.map());
  const cell = rivers.cellOf(tile);
  return rivers.rank(cell) !== 0 && rivers.monsoon(cell) !== Monsoon.None;
}

/** Ships that break the ice, the best first. */
const ICE_BREAKERS = [UnitType.AircraftCarrier, UnitType.Warship];
/** A ship sent there already counts, this close to the coast (tiles). */
const ON_ITS_WAY = 30;
/** None leaves for a coast it would open later than this: the winter ends. */
const ICE_TRIP_TICKS = 1200;

/** How long `ship` takes to break its way to `off` (ticks): by sea, which may
 *  be around half a continent. */
function tripThroughIce(mg: Game, ship: Unit, off: TileRef): number {
  const warship = ship.type() === UnitType.Warship;
  const open = warship ? 1 : CARRIER_TICKS_PER_TILE;
  const ice = warship ? WARSHIP_ICE_TICKS : CARRIER_TICKS_PER_TILE;
  const reach = ICE_TRIP_TICKS / open;
  if (mg.euclideanDistSquared(ship.tile(), off) > reach * reach) {
    return Infinity;
  }
  const route = new WaterPathFinder(mg).findPath(
    ship.tile(),
    off,
    null,
    ice / open,
  );
  if (route === null) return Infinity;
  let ticks = 0;
  for (const tile of route) ticks += mg.isSolidIce(tile) ? ice : open;
  return ticks;
}

/**
 * Sends a ship through the ice to the coast of `target` that `player` would
 * land on, so that boats can follow in the channel it leaves. Whether one
 * goes.
 */
export function openTheIce(
  mg: Game,
  player: Player,
  target: Player,
  random: PseudoRandom,
): boolean {
  // Its fleet is on its way to a landing: that comes first.
  if (!mg.config().seasons() || player.landing !== null) return false;
  const free = (u: Unit) =>
    u.isActive() &&
    !u.isUnderConstruction() &&
    u.warshipState().state === "patrolling" &&
    u.targetUnit() === undefined;
  const fleet = ICE_BREAKERS.flatMap((type) => player.units(type));
  const ships = fleet.filter(free);
  if (ships.length === 0 || !random.chance(dialsOf(mg).openIceOdds)) {
    return false;
  }
  const shores = (p: Player) => {
    const tiles: TileRef[] = [];
    p.borderTiles().forEach((t) => {
      if (mg.isOceanShore(t)) tiles.push(t);
    });
    return tiles;
  };
  // From a shore in the ice, no boat would leave for theirs anyway.
  const open = (shore: TileRef) =>
    mg.neighbors(shore).some((t) => mg.isWater(t) && !mg.isClosedWater(t));
  const closest = closestTwoTiles(
    mg,
    shores(player).filter(open),
    shores(target),
  );
  if (closest === null) return false;
  const off = mg.neighbors(closest.y).find((t) => mg.isSolidIce(t));
  // Under guns, the captain would refuse the order.
  if (off === undefined || underCoastalGuns(mg, player, off)) return false;
  const near = ON_ITS_WAY * ON_ITS_WAY;
  // On its way to another coast, it goes on: called from one to the next, it
  // would open none.
  const beforeOthers = (station: TileRef) =>
    mg.isSolidIce(station) &&
    mg
      .neighbors(station)
      .some((t) => mg.isLand(t) && mg.hasOwner(t) && mg.owner(t) !== player);
  const sent = fleet.some((u) => {
    const station = u.warshipState().patrolTile;
    return (
      station !== undefined &&
      (beforeOthers(station) || mg.euclideanDistSquared(station, off) < near)
    );
  });
  if (sent) return false;
  let ship: Unit | null = null;
  let soonest = ICE_TRIP_TICKS;
  for (const u of ships) {
    const sea = mg.getWaterComponent(u.tile());
    if (
      sea === null ||
      !mg.hasWaterComponent(closest.x, sea) ||
      !cutOffByIce(mg, u.tile(), off)
    ) {
      continue;
    }
    const trip = tripThroughIce(mg, u, off);
    if (trip < soonest) {
      ship = u;
      soonest = trip;
    }
  }
  if (ship === null) return false;
  mg.addExecution(new MoveWarshipExecution(player, [ship.id()], off));
  return true;
}
