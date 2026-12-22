import { TileRef } from "@sovnation/engine-api/game/GameMap";
import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import {
  COASTAL_BATTERY_DAMAGE,
  COASTAL_BATTERY_RELOAD_TICKS,
  COASTAL_STRIP_WIDTH,
  coastalBatteryRange,
} from "@sovnation/engine-lib/game/CoastalBattery";
import { zInt, zRef } from "@sovnation/engine-lib/snapshot/SnapshotType";
import { z } from "zod";
import { gunOn } from "../game/CoastalToll";
import { Execution, Game, Player, Unit } from "../game/Game";
import { execSnapshotType } from "../snapshot/ExecutionSnapshot";
import type {
  ExecRecord,
  SnapshotReader,
  SnapshotWriter,
} from "../snapshot/SnapshotContext";
import { ShellExecution } from "./ShellExecution";

/** Ships a battery shoots at, most dangerous first. */
const TARGETS = [
  UnitType.TransportShip,
  UnitType.Warship,
  UnitType.AircraftCarrier,
  UnitType.Submarine,
];

/**
 * SovNation coastal battery: a gun on the shore. It shells the enemy ships
 * that come into the strip of water along the coast it defends
 * (game/CoastalToll.ts), boats first, one every COASTAL_BATTERY_RELOAD_TICKS,
 * and only those no closer battery has in its sights (gunOn). A submerged
 * submarine can't be targeted. Its wall (landing losses) is applied by
 * TransportShipExecution.
 */
export class CoastalBatteryExecution implements Execution {
  private active = true;
  private mg: Game;
  private lastShot = -COASTAL_BATTERY_RELOAD_TICKS;

  constructor(private battery: Unit) {}

  init(mg: Game, _ticks: number): void {
    this.mg = mg;
  }

  tick(ticks: number): void {
    const battery = this.battery;
    if (!battery.isActive()) {
      this.active = false;
      return;
    }
    if (battery.isUnderConstruction()) return;
    if (ticks - this.lastShot < COASTAL_BATTERY_RELOAD_TICKS) return;
    const target = this.findTarget();
    if (target === null) return;
    this.lastShot = ticks;
    this.mg.addExecution(
      new ShellExecution(
        battery.tile(),
        battery.owner(),
        battery,
        target,
        COASTAL_BATTERY_DAMAGE,
      ),
    );
  }

  private findTarget(): Unit | null {
    let best: Unit | null = null;
    let bestPriority = Infinity;
    let bestDist = Infinity;
    for (const { unit, distSquared } of this.mg.nearbyUnits(
      this.battery.tile(),
      coastalBatteryRange(this.battery.level()) + COASTAL_STRIP_WIDTH,
      TARGETS,
    )) {
      if (!unit.isActive()) continue;
      if (unit.type() === UnitType.Submarine && !unit.isTargetable()) continue;
      const priority = TARGETS.indexOf(unit.type());
      if (
        (priority < bestPriority ||
          (priority === bestPriority && distSquared < bestDist)) &&
        gunOn(this.mg, unit) === this.battery
      ) {
        best = unit;
        bestPriority = priority;
        bestDist = distSquared;
      }
    }
    return best;
  }

  isActive(): boolean {
    return this.active;
  }

  activeDuringSpawnPhase(): boolean {
    return false;
  }

  snapshot(w: SnapshotWriter): ExecRecord {
    return CoastalBatterySnapshot.write({
      active: this.active,
      battery: w.unit(this.battery),
      lastShot: this.lastShot,
    });
  }

  restoreSnapshot(s: CoastalBatteryState, r: SnapshotReader): void {
    this.active = s.active;
    this.battery = r.unit(s.battery);
    this.lastShot = s.lastShot;
    this.mg = r.game;
  }
}

/**
 * True when `tile` (a shore tile of `defender`) lies behind one of the
 * defender's finished coastal batteries' walls.
 */
export function isWalledCoast(
  mg: Game,
  defender: Player,
  tile: TileRef,
): boolean {
  for (const battery of defender.units(UnitType.CoastalBattery)) {
    if (!battery.isActive() || battery.isUnderConstruction()) continue;
    const r = coastalBatteryRange(battery.level());
    if (mg.euclideanDistSquared(battery.tile(), tile) <= r * r) return true;
  }
  return false;
}

const CoastalBatteryStateSchema = z.object({
  active: z.boolean(),
  battery: zRef(),
  lastShot: zInt(),
});
type CoastalBatteryState = z.infer<typeof CoastalBatteryStateSchema>;

export const CoastalBatterySnapshot = execSnapshotType({
  name: "CoastalBattery",
  version: 1,
  schema: CoastalBatteryStateSchema,
  cls: () => CoastalBatteryExecution,
});
