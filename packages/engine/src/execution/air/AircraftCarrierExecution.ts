import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import { zInt, zRef } from "@sovnation/engine-lib/snapshot/SnapshotType";
import { z } from "zod";
import {
  Execution,
  Game,
  isUnit,
  OwnerComp,
  Unit,
  UnitParams,
} from "../../game/Game";
import { WaterPathFinder } from "../../pathfinding/PathFinder";
import { PathStatus } from "../../pathfinding/types";
import { execSnapshotType } from "../../snapshot/ExecutionSnapshot";
import {
  restoreWaterPathFinder,
  WaterPathFinderSchema,
  waterPathFinderState,
} from "../../snapshot/PathfinderSnapshots";
import type {
  ExecRecord,
  SnapshotReader,
  SnapshotWriter,
} from "../../snapshot/SnapshotContext";
import { staffFighters } from "./AirportExecution";
import {
  CARRIER_FIGHTERS,
  CARRIER_TICKS_PER_TILE,
  FIGHTER_RESPAWN_TICKS,
} from "./AirRules";

/**
 * An aircraft carrier: a huge, slow, gunless ship built at a port and sent
 * where you click, like a warship. It is a mobile air base: it keeps
 * CARRIER_FIGHTERS fighters over the sea around it and can launch
 * airlifts. Warships shoot at it like at an enemy warship; it relies on
 * its fighters and on an escort of warships.
 */
export class AircraftCarrierExecution implements Execution {
  private active = true;
  private mg: Game;
  private carrier: Unit | null = null;
  private pathfinder: WaterPathFinder;
  private lastFighterLaunch = -FIGHTER_RESPAWN_TICKS;

  constructor(
    private input: (UnitParams<UnitType.AircraftCarrier> & OwnerComp) | Unit,
  ) {}

  init(mg: Game, _ticks: number): void {
    this.mg = mg;
    this.pathfinder = new WaterPathFinder(mg);
    if (isUnit(this.input)) {
      this.carrier = this.input;
      return;
    }
    const spawn = this.input.owner.canBuild(
      UnitType.AircraftCarrier,
      this.input.patrolTile,
    );
    if (spawn === false) {
      this.active = false;
      return;
    }
    this.carrier = this.input.owner.buildUnit(UnitType.AircraftCarrier, spawn, {
      patrolTile: this.input.patrolTile,
    });
    this.input = this.carrier;
  }

  tick(ticks: number): void {
    const carrier = this.carrier;
    if (carrier === null || !carrier.isActive()) {
      this.active = false;
      return;
    }
    if (carrier.health() <= 0) {
      carrier.delete();
      this.active = false;
      return;
    }
    this.lastFighterLaunch = staffFighters(
      this.mg,
      carrier,
      CARRIER_FIGHTERS,
      this.lastFighterLaunch,
    );
    if (ticks % CARRIER_TICKS_PER_TILE !== 0) return;
    const dst = carrier.warshipState().patrolTile;
    if (dst === undefined || dst === carrier.tile()) return;
    const result = this.pathfinder.next(carrier.tile(), dst);
    if (result.status === PathStatus.NEXT) {
      carrier.move(result.node);
    } else if (result.status === PathStatus.NOT_FOUND) {
      // Unreachable: stay put.
      carrier.updateWarshipState({ patrolTile: carrier.tile() });
    }
  }

  isActive(): boolean {
    return this.active;
  }

  activeDuringSpawnPhase(): boolean {
    return false;
  }

  snapshot(w: SnapshotWriter): ExecRecord {
    if (!isUnit(this.input) && this.carrier === null) {
      // Never initialized: nothing to restore but the order itself.
      return AircraftCarrierSnapshot.write({
        active: this.active,
        carrier: null,
        pathfinder: null,
        owner: w.player(this.input.owner),
        patrolTile: this.input.patrolTile,
        lastFighterLaunch: this.lastFighterLaunch,
      });
    }
    const carrier = this.carrier ?? (this.input as Unit);
    return AircraftCarrierSnapshot.write({
      active: this.active,
      carrier: w.unit(carrier),
      pathfinder: waterPathFinderState(this.pathfinder),
      owner: w.player(carrier.owner()),
      patrolTile: carrier.tile(),
      lastFighterLaunch: this.lastFighterLaunch,
    });
  }

  restoreSnapshot(s: CarrierState, r: SnapshotReader): void {
    this.active = s.active;
    this.lastFighterLaunch = s.lastFighterLaunch;
    if (s.carrier !== null) {
      this.carrier = r.unit(s.carrier);
      this.input = this.carrier;
      this.mg = r.game;
      this.pathfinder =
        s.pathfinder !== null
          ? restoreWaterPathFinder(r.game, s.pathfinder)
          : new WaterPathFinder(r.game);
    } else {
      this.carrier = null;
      this.input = { owner: r.player(s.owner), patrolTile: s.patrolTile };
    }
  }
}

const CarrierStateSchema = z.object({
  active: z.boolean(),
  carrier: zRef().nullable(),
  pathfinder: WaterPathFinderSchema.nullable(),
  owner: zInt(),
  patrolTile: zInt(),
  lastFighterLaunch: zInt(),
});
type CarrierState = z.infer<typeof CarrierStateSchema>;

export const AircraftCarrierSnapshot = execSnapshotType({
  name: "AircraftCarrier",
  version: 1,
  schema: CarrierStateSchema,
  cls: () => AircraftCarrierExecution,
});
