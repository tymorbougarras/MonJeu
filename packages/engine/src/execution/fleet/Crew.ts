import type { FleetCount, FleetOrder } from "@sovnation/engine-api/game/Fleets";
import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import type { Formation } from "@sovnation/engine-lib/game/Formation";
import { SHIP_SERVICE_HULL } from "@sovnation/engine-lib/game/SeaRules";
import {
  fleetIndex,
  FleetMission,
  leaveMission,
  missionOf,
  shipsOf,
} from "../../game/Fleet";
import type { Game, Player, Unit } from "../../game/Game";
import { fleetPosts } from "../utils/FleetPlaces";
import { openWaterNear } from "./Waters";

/**
 * SovNation: which ships do what. The nearest and soundest free ones take a
 * mission, one away to mend has a free one stand in for it, and those that
 * are not needed any more go back to guard the coast.
 */

/** A ship only replaces one that is mending from this close (tiles). */
const STAND_IN_RANGE = 250;
/** ...and any only with this much of its hull. */
const SOUND_HULL = 0.5;
/** Water to guard the coast from is looked for this far from the port. */
const HOME_REACH = 40;

function hull(ship: Unit): number {
  return ship.health() / ship.maxHealth();
}

/** Able to carry out an order now, and not away to mend. */
export function isFit(ship: Unit): boolean {
  return (
    ship.isActive() &&
    ship.warshipState().state === "patrolling" &&
    hull(ship) >= SHIP_SERVICE_HULL
  );
}

export function crewOf(owner: Player, mission: FleetMission): Unit[] {
  return shipsOf(owner).filter((s) => s.missionId() === mission.id);
}

function canReach(mg: Game, ship: Unit, place: TileRef): boolean {
  const sea = mg.getWaterComponent(place);
  return (
    (sea !== null && mg.hasWaterComponent(ship.tile(), sea)) ||
    mg.joinedInSummer(ship.tile(), place)
  );
}

/** How far a ship is, a damaged one further than it looks. */
function cost(mg: Game, ship: Unit, place: TileRef): number {
  return (
    Math.sqrt(mg.euclideanDistSquared(ship.tile(), place)) * (2 - hull(ship))
  );
}

/**
 * The ships an order for `counts` at `place` takes: the free ones first, then
 * those merely sent somewhere, then those of the other missions; the ones
 * away to mend come last and join later.
 */
export function pickShips(
  mg: Game,
  owner: Player,
  counts: FleetCount,
  place: TileRef,
  /** The mission they are for, whose own ships are not looked at. */
  except: number | null = null,
): Unit[] {
  const rank = (ship: Unit) => {
    const mission = missionOf(ship);
    const busy = mission === null ? 0 : mission.order === "send" ? 1 : 2;
    return busy + (isFit(ship) ? 0 : 3);
  };
  const pool = shipsOf(owner)
    .filter(
      (s) =>
        (except === null || s.missionId() !== except) && canReach(mg, s, place),
    )
    .map((ship) => ({ ship, rank: rank(ship), cost: cost(mg, ship, place) }))
    .sort(
      (a, b) => a.rank - b.rank || a.cost - b.cost || a.ship.id() - b.ship.id(),
    );
  const left = [...counts];
  const taken: Unit[] = [];
  for (const { ship } of pool) {
    const i = fleetIndex(ship.type());
    if (left[i] <= 0) continue;
    left[i]--;
    taken.push(ship);
  }
  return taken;
}

/** Puts `ship` on `mission`, off whatever it was on. */
export function enlist(ship: Unit, mission: FleetMission): void {
  if (ship.missionId() === mission.id) return;
  leaveMission(ship);
  ship.setMissionId(mission.id);
}

/** Free again: it goes back to guard the coast, off its nearest port. */
export function release(mg: Game, ship: Unit): void {
  ship.setMissionId(null);
  const here = ship.tile();
  const sea = mg.getWaterComponent(here);
  const ports = ship
    .owner()
    .units(UnitType.Port)
    .filter(
      (p) =>
        p.isActive() && sea !== null && mg.hasWaterComponent(p.tile(), sea),
    )
    .sort(
      (a, b) =>
        mg.euclideanDistSquared(a.tile(), here) -
          mg.euclideanDistSquared(b.tile(), here) || a.id() - b.id(),
    );
  for (const port of ports) {
    const off = openWaterNear(mg, port.tile(), sea, HOME_REACH);
    if (off === null) continue;
    const [post] = fleetPosts(mg, ship.owner(), [ship], off);
    ship.updateWarshipState({ patrolTile: post });
    ship.setTargetTile(undefined);
    return;
  }
  // Up a river, or without a port: it guards the water it is in.
  ship.updateWarshipState({ patrolTile: here });
  ship.setTargetTile(undefined);
}

/** Every mission has the ships it should, as far as there are any. */
export function manMissions(mg: Game, owner: Player): void {
  for (const mission of owner.fleetMissions) {
    const crew = crewOf(owner, mission);
    for (let i = 0; i < mission.wanted.length; i++) {
      const on = crew.filter((s) => fleetIndex(s.type()) === i);
      const fit = on.filter(isFit);
      const wanted = mission.wanted[i];
      if (fit.length > wanted) {
        const byNeed = [...fit].sort(
          (a, b) =>
            cost(mg, b, mission.place) - cost(mg, a, mission.place) ||
            b.id() - a.id(),
        );
        for (const ship of byNeed.slice(0, fit.length - wanted)) {
          mission.told = mission.told.filter((id) => id !== ship.id());
          release(mg, ship);
        }
      }
      if (fit.length >= wanted) {
        if (wanted === 0) {
          for (const s of on) if (!isFit(s)) release(mg, s);
        }
        continue;
      }
      if (mission.order === "send") {
        // Sent there by name: a ship that is lost is not replaced.
        mission.wanted[i] = Math.min(wanted, on.length);
        continue;
      }
      const lost = wanted - on.length;
      const free = shipsOf(owner)
        .filter(
          (s) =>
            s.missionId() === null &&
            fleetIndex(s.type()) === i &&
            isFit(s) &&
            hull(s) >= SOUND_HULL &&
            canReach(mg, s, mission.place),
        )
        .map((ship) => ({ ship, cost: cost(mg, ship, mission.place) }))
        .sort((a, b) => a.cost - b.cost || a.ship.id() - b.ship.id());
      let taken = 0;
      for (const { ship, cost } of free) {
        if (taken >= wanted - fit.length) break;
        if (taken >= lost && cost > STAND_IN_RANGE) break;
        ship.setMissionId(mission.id);
        taken++;
      }
    }
  }
}

const FORMATION: Record<FleetOrder, Formation> = {
  send: "line",
  support: "line",
  land: "line",
  hold: "line",
  hunt: "patrol",
};

/** Sends to the mission's place those of its ships that don't know it yet. */
export function sendCrew(
  mg: Game,
  owner: Player,
  mission: FleetMission,
  /** Given just now, it comes before a fight... */
  isNew = false,
  /** ...and, to ships chosen one by one, before a repair. */
  byHand = false,
  at = mission.place,
): void {
  const told = new Set(mission.told);
  const ships = crewOf(owner, mission).filter(
    (s) => !told.has(s.id()) && (byHand || isFit(s)),
  );
  if (ships.length === 0) return;
  const posts = fleetPosts(mg, owner, ships, at, FORMATION[mission.order]);
  ships.forEach((ship, i) => {
    mission.told.push(ship.id());
    ship.updateWarshipState({ patrolTile: posts[i] });
    ship.setTargetTile(undefined);
    if (isNew) ship.noteOrder();
  });
}

/** The mission gathers elsewhere: every ship is told, but the submarines that
 *  hold a gun or a port (Raids.ts). */
export function moveMission(mission: FleetMission, place: TileRef): void {
  if (place === mission.place) return;
  mission.place = place;
  mission.told = (mission.raids ?? []).map((r) => r.ship);
}
