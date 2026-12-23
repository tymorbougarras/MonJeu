import {
  FLEET_ORDERS,
  FLEET_STAGES,
  FLEET_TYPES,
  FleetCount,
  FleetOrder,
  FleetStage,
} from "@sovnation/engine-api/game/Fleets";
import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import {
  zInt,
  zNum,
  zPlayerRef,
  zTile,
} from "@sovnation/engine-lib/snapshot/SnapshotType";
import { z } from "zod";
import type { Player, Unit } from "./Game";

/** What a submarine of a mission is to hold, by their ids, and where from. */
export interface Raid {
  ship: number;
  building: number;
  post: TileRef;
}

/**
 * SovNation: one of a country's missions at sea, kept by Player.fleetMissions
 * and run by FleetExecution. Each of its ships knows its number
 * (Unit.missionId).
 */
export interface FleetMission {
  id: number;
  order: FleetOrder;
  /** Where it was given. */
  tile: TileRef;
  /** The country it is against, or null. */
  target: Player | null;
  /** Warships, submarines and carriers it should have. */
  wanted: FleetCount;
  /** The tick it was given. */
  since: number;
  /** Where its ships gather now. */
  place: TileRef;
  /** The ships that were sent to `place`. Any other of its ships has yet to
   *  be told. */
  told: number[];
  stage: FleetStage;
  /** The tick that stage began. */
  stageAt: number;
  /** A landing: the share of the army it carries, 0 to 1. */
  share: number;
  /** A landing: the tick its boats leave, to come up behind the ships. */
  departs: number;
  /** A landing: our coast its soldiers walk to, and the tick by which they are
   *  all there. */
  muster?: { from: TileRef; by: number };
  /** A landing: where its boats go, once they have left. */
  beaches: TileRef[];
  /** The enemy ship it is to sink, or null. */
  prey: number | null;
  /** Which of PASSAGES it holds, or null. */
  passage: number | null;
  /** Gold it brought in. */
  gold: number;
  /** The guns and ports its submarines are on (execution/fleet/Raids.ts). */
  raids?: Raid[];
  /**
   * Its ships lie at `place`, out of reach of guns that a submarine is about
   * to silence, and go on to `goal` then, or at the tick `until`: null as
   * long as they have not come there.
   */
  holdsOff?: { goal: TileRef; until: number | null };
}

/** Its place in a FleetCount. */
export function fleetIndex(type: UnitType): number {
  return FLEET_TYPES.indexOf(type as (typeof FLEET_TYPES)[number]);
}

/** Every ship of `player` that takes orders. */
export function shipsOf(player: Player): Unit[] {
  return player
    .units(...FLEET_TYPES)
    .filter((u) => u.isActive() && !u.isUnderConstruction());
}

/** The mission `ship` is on, or null: it is free. */
export function missionOf(ship: Unit): FleetMission | null {
  const id = ship.missionId();
  if (id === null) return null;
  return ship.owner().fleetMissions.find((m) => m.id === id) ?? null;
}

/** Takes `ship` off its mission, which asks for one ship less from now on. */
export function leaveMission(ship: Unit): void {
  const mission = missionOf(ship);
  ship.setMissionId(null);
  if (mission === null) return;
  const i = fleetIndex(ship.type());
  mission.wanted[i] = Math.max(0, mission.wanted[i] - 1);
  mission.told = mission.told.filter((id) => id !== ship.id());
  mission.raids = mission.raids?.filter((r) => r.ship !== ship.id());
}

export function shipsWanted(mission: FleetMission): number {
  return mission.wanted[0] + mission.wanted[1] + mission.wanted[2];
}

export const FleetMissionSchema = z.object({
  id: zInt(),
  order: z.enum(FLEET_ORDERS),
  tile: zTile(),
  target: zPlayerRef().nullable(),
  wanted: z.tuple([zInt(), zInt(), zInt()]),
  since: zInt(),
  place: zTile(),
  told: z.array(zInt()),
  stage: z.enum(FLEET_STAGES),
  stageAt: zInt(),
  share: zNum(),
  departs: zInt(),
  beaches: z.array(zTile()),
  prey: zInt().nullable(),
  passage: zInt().nullable(),
  gold: zInt(),
  raids: z
    .array(z.object({ ship: zInt(), building: zInt(), post: zTile() }))
    .optional(),
  holdsOff: z.object({ goal: zTile(), until: zInt().nullable() }).optional(),
  muster: z.object({ from: zTile(), by: zInt() }).optional(),
});
