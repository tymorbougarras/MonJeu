import { TileRef } from "@sovnation/engine-api/game/GameMap";
import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import { SUBMARINE_RELOAD_SECONDS } from "@sovnation/engine-lib/game/Balance";
import { zInt, zRef } from "@sovnation/engine-lib/snapshot/SnapshotType";
import { z } from "zod";
import {
  Execution,
  Game,
  isUnit,
  OwnerComp,
  Unit,
  UnitParams,
} from "../game/Game";
import { WaterPathFinder } from "../pathfinding/PathFinder";
import { PathStatus } from "../pathfinding/types";
import { execSnapshotType } from "../snapshot/ExecutionSnapshot";
import {
  restoreWaterPathFinder,
  WaterPathFinderSchema,
  waterPathFinderState,
} from "../snapshot/PathfinderSnapshots";
import type {
  ExecRecord,
  SnapshotReader,
  SnapshotWriter,
} from "../snapshot/SnapshotContext";

/** Enemy ships, ports and airports spot a submarine this close (tiles). */
export const SUBMARINE_DETECTION_RANGE = 30;
/** After firing, a submarine stays revealed this long (ticks, 20 s). */
export const SUBMARINE_REVEAL_TICKS = 200;
/** Reload time of its single atom bomb (ticks, 2 min). */
export const SUBMARINE_RELOAD_TICKS = SUBMARINE_RELOAD_SECONDS * 10;
/** Moves one tile every this many ticks. */
export const SUBMARINE_TICKS_PER_TILE = 2;
/** Detection is re-checked every this many ticks. */
const DETECTION_INTERVAL = 5;

const DETECTORS = [
  UnitType.Warship,
  UnitType.AircraftCarrier,
  UnitType.Port,
  UnitType.Airport,
];

/**
 * A nuclear missile submarine (SSBN): a mobile silo built at a port and sent
 * where you click, like a warship. It carries one atom bomb with a slow
 * reload, and it is stealthy rather than invisible: it can't be targeted
 * (and enemies don't see it) unless it sails near an enemy warship,
 * carrier, port or airport, or has just fired. It has no gun.
 */
export class SubmarineExecution implements Execution {
  private active = true;
  private mg: Game;
  private sub: Unit | null = null;
  private pathfinder: WaterPathFinder;

  constructor(
    private input: (UnitParams<UnitType.Submarine> & OwnerComp) | Unit,
  ) {}

  init(mg: Game, _ticks: number): void {
    this.mg = mg;
    this.pathfinder = new WaterPathFinder(mg);
    if (isUnit(this.input)) {
      this.sub = this.input;
      return;
    }
    const spawn = this.input.owner.canBuild(
      UnitType.Submarine,
      this.input.patrolTile,
    );
    if (spawn === false) {
      this.active = false;
      return;
    }
    this.sub = this.input.owner.buildUnit(UnitType.Submarine, spawn, {
      patrolTile: this.input.patrolTile,
    });
    this.input = this.sub;
    this.sub.setTargetable(false);
  }

  tick(ticks: number): void {
    const sub = this.sub;
    if (sub === null || !sub.isActive()) {
      this.active = false;
      return;
    }
    if (sub.health() <= 0) {
      sub.delete();
      this.active = false;
      return;
    }

    const lastLaunch = sub.missileTimerQueue()[0];
    if (
      lastLaunch !== undefined &&
      ticks - lastLaunch >= SUBMARINE_RELOAD_TICKS
    ) {
      sub.reloadMissile();
    }

    const firedRecently =
      lastLaunch !== undefined && ticks - lastLaunch < SUBMARINE_REVEAL_TICKS;
    if (firedRecently) {
      sub.setTargetable(true);
    } else if (ticks % DETECTION_INTERVAL === 0) {
      sub.setTargetable(isSubmarineSpotted(this.mg, sub.tile(), sub));
    }

    if (ticks % SUBMARINE_TICKS_PER_TILE !== 0) return;
    const dst = sub.warshipState().patrolTile;
    if (dst === undefined || dst === sub.tile()) return;
    const result = this.pathfinder.next(sub.tile(), dst);
    if (result.status === PathStatus.NEXT) {
      sub.move(result.node);
    } else if (result.status === PathStatus.NOT_FOUND) {
      sub.updateWarshipState({ patrolTile: sub.tile() });
    }
  }

  isActive(): boolean {
    return this.active;
  }

  activeDuringSpawnPhase(): boolean {
    return false;
  }

  snapshot(w: SnapshotWriter): ExecRecord {
    if (!isUnit(this.input) && this.sub === null) {
      return SubmarineSnapshot.write({
        active: this.active,
        sub: null,
        pathfinder: null,
        owner: w.player(this.input.owner),
        patrolTile: this.input.patrolTile,
      });
    }
    const sub = this.sub ?? (this.input as Unit);
    return SubmarineSnapshot.write({
      active: this.active,
      sub: w.unit(sub),
      pathfinder: waterPathFinderState(this.pathfinder),
      owner: w.player(sub.owner()),
      patrolTile: sub.tile(),
    });
  }

  restoreSnapshot(s: SubmarineState, r: SnapshotReader): void {
    this.active = s.active;
    if (s.sub !== null) {
      this.sub = r.unit(s.sub);
      this.input = this.sub;
      this.mg = r.game;
      this.pathfinder =
        s.pathfinder !== null
          ? restoreWaterPathFinder(r.game, s.pathfinder)
          : new WaterPathFinder(r.game);
    } else {
      this.sub = null;
      this.input = { owner: r.player(s.owner), patrolTile: s.patrolTile };
    }
  }
}

/** True when an enemy warship, carrier, port or airport is close to `tile`. */
export function isSubmarineSpotted(
  mg: Game,
  tile: TileRef,
  sub: Unit,
): boolean {
  const owner = sub.owner();
  return mg.anyUnitNearby(
    tile,
    SUBMARINE_DETECTION_RANGE,
    DETECTORS,
    (u) =>
      u.isActive() &&
      u.owner() !== owner &&
      !u.owner().isFriendly(owner) &&
      !u.isUnderConstruction(),
  );
}

const SubmarineStateSchema = z.object({
  active: z.boolean(),
  sub: zRef().nullable(),
  pathfinder: WaterPathFinderSchema.nullable(),
  owner: zInt(),
  patrolTile: zInt(),
});
type SubmarineState = z.infer<typeof SubmarineStateSchema>;

export const SubmarineSnapshot = execSnapshotType({
  name: "Submarine",
  version: 1,
  schema: SubmarineStateSchema,
  cls: () => SubmarineExecution,
});
