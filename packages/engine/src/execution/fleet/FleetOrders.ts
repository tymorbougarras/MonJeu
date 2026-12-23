import type {
  FleetCount,
  FleetOrder,
  FleetRefusal,
} from "@sovnation/engine-api/game/Fleets";
import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  MessageType,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { canLandOn } from "@sovnation/engine-lib/game/Continents";
import { passageAt, passageTiles } from "@sovnation/engine-lib/game/Passages";
import {
  fleetIndex,
  FleetMission,
  shipsOf,
  shipsWanted,
} from "../../game/Fleet";
import type { Game, Player, Unit } from "../../game/Game";
import { isGrounded } from "../../game/influence/Embargo";
import { targetTransportTile } from "../../game/TransportShipUtils";
import { areFoesAtSea } from "../utils/NavalCombat";
import { formationTile } from "../utils/NavalFormation";
import {
  crewOf,
  enlist,
  manMissions,
  moveMission,
  pickShips,
  release,
  sendCrew,
} from "./Crew";
import { FleetExecution } from "./FleetExecution";
import {
  gunsCovering,
  landingPlace,
  openWaterNear,
  supportPlace,
} from "./Waters";

/** SovNation: what a player or a computer asks of its fleet, and why not. */

/** Orders of the same kind given this close to each other are one (tiles). */
const SAME_PLACE = 30;
/** How far from the place clicked the sea may be (tiles). */
const SEA_REACH = 60;

export interface FleetRequest {
  order: FleetOrder;
  tile: TileRef;
  ships: FleetCount;
  /** A landing: the share of the army it carries. */
  share?: number;
  /** An enemy ship to sink: the order follows it. */
  prey?: Unit;
}

export interface Aim {
  tile: TileRef;
  place: TileRef;
  target: Player | null;
  passage: number | null;
}

/** Gives `owner`'s ships an order. Why not, when it can't be. */
export function orderFleet(
  mg: Game,
  owner: Player,
  request: FleetRequest,
): FleetMission | FleetRefusal {
  if (request.ships.every((n) => n <= 0)) return "no_ships";
  const aim = aimAt(mg, owner, request);
  if (typeof aim === "string") return aim;
  const ships = pickShips(mg, owner, request.ships, aim.place);
  if (ships.length === 0) return noneFound(owner);
  return assign(mg, owner, request.order, aim, ships, {
    share: request.share ?? 0,
    prey: request.prey?.id() ?? null,
  });
}

/** Why there is no ship for an order that asked for some. */
export function noneFound(owner: Player): FleetRefusal {
  return shipsOf(owner).length > 0 ? "no_way" : "no_ships";
}

/** Sends these very ships to `tile`: chosen one by one, by a person. */
export function sendShips(
  mg: Game,
  owner: Player,
  ships: readonly Unit[],
  tile: TileRef,
): void {
  const place = formationTile(mg, tile, 0, 0);
  const aim: Aim = { tile, place, target: null, passage: null };
  assign(mg, owner, "send", aim, ships, { share: 0, prey: null }, true);
}

/** Where that order goes, and against whom. */
export function aimAt(
  mg: Game,
  owner: Player,
  { order, tile, prey, ships }: FleetRequest,
  /** Asked from outside a tick: leaves no trace. */
  peek = false,
): Aim | FleetRefusal {
  const none = { target: null, passage: null };
  const at = mg.owner(tile);
  const foe = at.isPlayer() && at !== owner ? (at as Player) : null;
  switch (order) {
    case "send":
      return { tile, place: formationTile(mg, tile, 0, 0), ...none };
    case "hunt": {
      const place = prey?.tile() ?? openWaterNear(mg, tile, null, SEA_REACH);
      return place === null ? "no_sea" : { tile, place, ...none };
    }
    case "hold": {
      const passage = passageAt(mg, tile);
      if (passage === null) return "no_passage";
      const place = passageTiles(mg)[passage]!;
      return { tile: place, place, target: null, passage };
    }
    case "support": {
      if (foe === null || !areFoesAtSea(mg, owner, foe)) return "not_at_war";
      const mission = { tile, place: tile } as FleetMission;
      const sea = homeSea(mg, owner);
      const place =
        supportPlace(mg, mission, owner, foe, sea, peek) ??
        openWaterNear(mg, tile, sea, SEA_REACH);
      return place === null
        ? "no_sea"
        : { tile, place, target: foe, passage: null };
    }
    case "land": {
      if (foe === null || !owner.canAttackPlayer(foe)) return "no_beach";
      const beach = targetTransportTile(mg, owner, tile);
      if (beach === null) return "no_beach";
      // Across an ocean the boats stay in port, unless a carrier leads them.
      if (ships[2] <= 0 && !canLandOn(mg, owner, beach)) return "no_carrier";
      const place = landingPlace(
        mg,
        beach,
        gunsCovering(mg, foe, beach),
        homeSea(mg, owner),
        beach,
      );
      return place === null
        ? "no_beach"
        : { tile: beach, place, target: foe, passage: null };
    }
  }
}

/** The sea most of its ships sail on. */
function homeSea(mg: Game, owner: Player): number | null {
  const count = new Map<number, number>();
  for (const ship of owner.units(UnitType.Warship, UnitType.AircraftCarrier)) {
    const sea = mg.getWaterComponent(ship.tile());
    if (sea !== null) count.set(sea, (count.get(sea) ?? 0) + 1);
  }
  let best: number | null = null;
  for (const [sea, n] of count) {
    if (best === null || n > count.get(best)!) best = sea;
  }
  return best;
}

function assign(
  mg: Game,
  owner: Player,
  order: FleetOrder,
  aim: Aim,
  ships: readonly Unit[],
  extra: { share: number; prey: number | null },
  byHand = false,
): FleetMission {
  const same = missionLike(mg, owner, order, aim, extra.prey);
  const mission: FleetMission = same ?? {
    id: nextId(owner),
    order,
    tile: aim.tile,
    target: aim.target,
    wanted: [0, 0, 0],
    since: mg.ticks(),
    place: aim.place,
    told: [],
    stage: "sailing",
    stageAt: mg.ticks(),
    share: extra.share,
    beaches: [],
    prey: extra.prey,
    passage: aim.passage,
    gold: 0,
  };
  if (same === undefined) owner.fleetMissions.push(mission);
  else mission.share = extra.share;
  const joining = new Set(ships);
  if (
    order !== "send" ||
    crewOf(owner, mission).every((ship) => joining.has(ship))
  ) {
    mission.tile = aim.tile;
    moveMission(mission, aim.place);
  }
  for (const ship of ships) {
    if (ship.missionId() === mission.id) continue;
    enlist(ship, mission);
    mission.wanted[fleetIndex(ship.type())]++;
  }
  // Those chosen again go again, whatever they were doing.
  const chosen = new Set(ships.map((s) => s.id()));
  mission.told = mission.told.filter((id) => !chosen.has(id));
  dropEmpty(mg, owner);
  // Beside others already there, they leave those where they are.
  sendCrew(mg, owner, mission, true, byHand, aim.place);
  command(mg, owner);
  if (isGrounded(mg, owner)) refuse(mg, owner, "events_display.grounded_fleet");
  return mission;
}

/** The mission that such an order would only add ships to. */
export function missionLike(
  mg: Game,
  owner: Player,
  order: FleetOrder,
  aim: Aim,
  prey: number | null,
): FleetMission | undefined {
  return owner.fleetMissions.find(
    (m) => m.order === order && isSameAim(mg, m, aim, prey),
  );
}

function isSameAim(
  mg: Game,
  mission: FleetMission,
  aim: Aim,
  prey: number | null,
): boolean {
  if (mission.prey !== prey || mission.target !== aim.target) return false;
  if (mission.passage !== null) return mission.passage === aim.passage;
  if (mission.order === "support") return true;
  return (
    mission.stage !== "boats" &&
    mg.euclideanDistSquared(mission.tile, aim.tile) <= SAME_PLACE * SAME_PLACE
  );
}

/** A number no mission of its owner has, the next one of the last. */
function nextId(owner: Player): number {
  return owner.fleetMissions.reduce((id, m) => Math.max(id, m.id), 0) + 1;
}

/** Missions that every ship has left are over. */
function dropEmpty(mg: Game, owner: Player): void {
  for (const m of owner.fleetMissions) {
    if (shipsWanted(m) > 0) continue;
    for (const ship of crewOf(owner, m)) release(mg, ship);
  }
  owner.fleetMissions = owner.fleetMissions.filter((m) => shipsWanted(m) > 0);
}

/** Changes how many ships a mission has: none calls it off. */
export function changeMission(
  mg: Game,
  owner: Player,
  id: number,
  ships: FleetCount,
): void {
  const mission = owner.fleetMissions.find((m) => m.id === id);
  if (mission === undefined) return;
  const more: FleetCount = [0, 0, 0];
  const crew = crewOf(owner, mission);
  for (let i = 0; i < ships.length; i++) {
    const has = crew.filter((s) => fleetIndex(s.type()) === i).length;
    more[i] = Math.max(0, ships[i] - has);
  }
  // Asked for by hand, they may come from another mission.
  const taken = pickShips(mg, owner, more, mission.place, mission.id);
  for (const ship of taken) enlist(ship, mission);
  mission.wanted = [...ships];
  manMissions(mg, owner);
  dropEmpty(mg, owner);
  if (!owner.fleetMissions.includes(mission)) return;
  sendCrew(mg, owner, mission, true);
  command(mg, owner);
}

/** Someone runs its missions from now on. */
function command(mg: Game, owner: Player): void {
  const isRun = (e: unknown) =>
    e instanceof FleetExecution && e.commands(owner);
  if (!mg.executions().some(isRun)) {
    mg.addExecution(new FleetExecution(owner));
  }
}

const REFUSED: Record<FleetRefusal, string> = {
  no_ships: "events_display.fleet_no_ships",
  no_way: "events_display.ships_no_way",
  not_at_war: "events_display.fleet_not_at_war",
  no_beach: "events_display.landing_no_coast",
  no_carrier: "events_display.needs_carrier",
  no_passage: "events_display.fleet_no_passage",
  no_sea: "events_display.ships_no_way",
};

export function tellRefusal(
  mg: Game,
  owner: Player,
  why: FleetRefusal,
  tile: TileRef,
): void {
  refuse(mg, owner, REFUSED[why], tile);
}

function refuse(mg: Game, owner: Player, why: string, tile?: TileRef): void {
  if (owner.type() !== PlayerType.Human) return;
  mg.displayMessage(
    why,
    MessageType.ATTACK_FAILED,
    owner.id(),
    undefined,
    undefined,
    undefined,
    undefined,
    tile,
  );
}
