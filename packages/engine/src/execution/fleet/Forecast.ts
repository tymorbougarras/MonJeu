import type {
  FleetAsk,
  FleetCount,
  FleetForecast,
  FleetOrder,
  FleetRefusal,
} from "@sovnation/engine-api/game/Fleets";
import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import { PASSAGE_RANGE, tollOf } from "@sovnation/engine-lib/game/Passages";
import { sailingTicks } from "@sovnation/engine-lib/game/SeaPace";
import {
  HUNT_RANGE,
  isShipInService,
  SEA_FIRE_RANGE,
  seaFirePercent,
  shipWeight,
} from "@sovnation/engine-lib/game/SeaRules";
import { fightingFront, toFrontSquared } from "../../game/FightingFront";
import { fleetIndex } from "../../game/Fleet";
import type { Game, Player, Unit } from "../../game/Game";
import { WaterPathFinder } from "../../pathfinding/PathFinder";
import { landingBeaches } from "../strike/LandingExecution";
import { areFoesAtSea } from "../utils/NavalCombat";
import { isFit } from "./Crew";
import { huntersFor } from "./FleetOrderExecution";
import { type Aim, aimAt, crewFor, missionLike } from "./FleetOrders";
import { raidsOf } from "./Raids";
import { cargoOf, paysToll } from "./Tolls";
import { gunsCovering } from "./Waters";

/**
 * SovNation: what an order to the fleet would do if it were given now: which
 * ships go, how long they take, and what it brings. Asked by a person's screen
 * between two ticks, it changes nothing and leaves nothing behind.
 */
export function forecastFleet(
  mg: Game,
  owner: Player,
  ask: FleetAsk,
): FleetForecast {
  const prey = ask.prey === undefined ? undefined : mg.unit(ask.prey);
  if (ask.prey !== undefined && !prey?.isActive()) return refused("no_way");
  const ships: FleetCount =
    prey === undefined ? ask.ships : [huntersFor(mg, owner, prey), 0, 0];
  if (ships.every((n) => n <= 0)) return refused("no_ships");
  const { order, tile } = ask;
  const aim = aimAt(mg, owner, { order, tile, ships, prey }, true);
  if (typeof aim === "string") return refused(aim);
  const taken = crewFor(mg, owner, { order, ships }, aim);
  if (typeof taken === "string") return refused(taken);
  const going = taken.filter(isFit);
  const count: FleetCount = [0, 0, 0];
  for (const ship of going) count[fleetIndex(ship.type())]++;
  const same = missionLike(mg, owner, order, aim, prey?.id() ?? null);
  const stays = [null, same?.id];
  const forecast: FleetForecast = {
    refusal: null,
    ships: count,
    mending: taken.length - going.length,
    leaving: taken.filter((s) => !stays.includes(s.missionId())).length,
    ticks: ticksToSail(mg, going, aim.place),
    place: aim.place,
  };
  switch (order) {
    case "send":
      break;
    case "support":
      forecast.fire = fireThere(mg, owner, aim, going);
      Object.assign(forecast, underWater(mg, owner, order, aim, going));
      break;
    case "land":
      forecast.guns = gunsCovering(mg, aim.target!, aim.tile).length;
      forecast.boats = landingBeaches(mg, owner, aim.tile).length;
      Object.assign(forecast, underWater(mg, owner, order, aim, going));
      break;
    case "hold":
      forecast.passage = aim.passage!;
      Object.assign(forecast, trafficAt(mg, owner, aim.place));
      break;
    case "hunt":
      forecast.enemies = enemiesAround(mg, owner, aim.place);
      break;
  }
  return forecast;
}

function refused(refusal: FleetRefusal): FleetForecast {
  const none: FleetCount = [0, 0, 0];
  return { refusal, ships: none, mending: 0, leaving: 0, ticks: 0, place: 0 };
}

/** How long the nearest of `ships` takes to be there, at their pace. */
function ticksToSail(mg: Game, ships: readonly Unit[], place: TileRef): number {
  let nearest: Unit | null = null;
  let best = Infinity;
  for (const ship of ships) {
    const d = mg.euclideanDistSquared(ship.tile(), place);
    if (d < best) {
      nearest = ship;
      best = d;
    }
  }
  if (nearest === null) return 0;
  const route = new WaterPathFinder(mg).findPath(nearest.tile(), place);
  return sailingTicks(
    ships.map((s) => s.type()),
    route?.length ?? mg.manhattanDist(nearest.tile(), place),
  );
}

/** What the submarines that go there would each hold. */
function underWater(
  mg: Game,
  owner: Player,
  order: FleetOrder,
  aim: Aim,
  going: readonly Unit[],
): Pick<FleetForecast, "silenced" | "closed"> {
  const subs = going.filter((s) => s.type() === UnitType.Submarine);
  if (subs.length === 0) return {};
  const hasShips = order === "land" || subs.length < going.length;
  const mission = { order, tile: aim.tile, place: aim.place };
  const held = new Set(
    raidsOf(mg, owner, mission, aim.target!, subs, hasShips).map(
      (r) => r.building,
    ),
  );
  const ports = [...held].filter(
    (id) => mg.unit(id)?.type() === UnitType.Port,
  ).length;
  return { silenced: held.size - ports, closed: ports };
}

/** What the ground the two armies fight over nearest to them costs, then. */
function fireThere(
  mg: Game,
  owner: Player,
  { place, target }: Aim,
  going: readonly Unit[],
): FleetForecast["fire"] {
  const foe = target!;
  const reach = SEA_FIRE_RANGE * SEA_FIRE_RANGE;
  const front = fightingFront(mg, owner, foe, true);
  const near = front.filter((t) => mg.euclideanDistSquared(t, place) <= reach);
  if (near.length === 0) return undefined;
  const spot = near.reduce((a, b) =>
    mg.euclideanDistSquared(b, place) < mg.euclideanDistSquared(a, place)
      ? b
      : a,
  );
  const there = (player: Player) => {
    let weight = 0;
    for (const type of [UnitType.Warship, UnitType.AircraftCarrier] as const) {
      for (const ship of player.units(type)) {
        if (!isShipInService(ship) || going.includes(ship)) continue;
        if (toFrontSquared(mg, [spot], ship.tile()) > reach) continue;
        weight += shipWeight(type);
      }
    }
    return weight;
  };
  const mine = going.reduce((n, s) => n + shipWeight(s.type()), there(owner));
  const theirs = there(foe);
  const attacking = owner
    .outgoingAttacks()
    .some((a) => a.isActive() && !a.retreating() && a.target() === foe);
  return {
    percent: attacking
      ? seaFirePercent(mine, theirs)
      : seaFirePercent(theirs, mine),
    defending: !attacking,
  };
}

/** The merchants in that passage that would pay `owner`, and what. */
function trafficAt(
  mg: Game,
  owner: Player,
  at: TileRef,
): Pick<FleetForecast, "merchants" | "toll"> {
  let merchants = 0;
  let gold = 0;
  for (const { unit } of mg.nearbyUnits(
    at,
    PASSAGE_RANGE,
    UnitType.TradeShip,
  )) {
    if (!unit.isActive() || !paysToll(mg, owner, unit)) continue;
    const toll = tollOf(cargoOf(mg, unit));
    // Empty, or out of a save made before the tolls.
    if (toll <= 0) continue;
    merchants++;
    gold += toll;
  }
  return {
    merchants,
    toll: merchants === 0 ? 0 : Math.round(gold / merchants),
  };
}

/** Enemy ships in the zone of a hunt around `place`. */
function enemiesAround(mg: Game, owner: Player, place: TileRef): number {
  return mg
    .nearbyUnits(place, HUNT_RANGE, [
      UnitType.Warship,
      UnitType.AircraftCarrier,
      UnitType.Submarine,
      UnitType.TransportShip,
      UnitType.TradeShip,
    ])
    .filter(
      ({ unit }) =>
        unit.isActive() &&
        // Nobody is told of one under the water.
        (unit.type() !== UnitType.Submarine || unit.isTargetable()) &&
        areFoesAtSea(mg, owner, unit.owner()),
    ).length;
}
