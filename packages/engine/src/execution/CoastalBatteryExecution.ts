import { TileRef } from "@sovnation/engine-api/game/GameMap";
import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import {
  COASTAL_BATTERY_DAMAGE,
  COASTAL_BATTERY_RELOAD_TICKS,
  COASTAL_STRIP_WIDTH,
  coastalBatteryRange,
} from "@sovnation/engine-lib/game/CoastalBattery";
import { RETURN_FIRE_TICKS } from "@sovnation/engine-lib/game/SeaRules";
import { zInt, zRef } from "@sovnation/engine-lib/snapshot/SnapshotType";
import { z } from "zod";
import { inSightsOf } from "../game/CoastalToll";
import { Execution, Game, Player, Unit } from "../game/Game";
import { execSnapshotType } from "../snapshot/ExecutionSnapshot";
import type {
  ExecRecord,
  SnapshotReader,
  SnapshotWriter,
} from "../snapshot/SnapshotContext";
import { ShellExecution } from "./ShellExecution";
import { reachesBack } from "./strike/ShoreFire";
import { areFoesAtSea } from "./utils/NavalCombat";

/** Ships a battery shoots at. */
const TARGETS = [
  UnitType.TransportShip,
  UnitType.Warship,
  UnitType.AircraftCarrier,
  UnitType.Submarine,
];

/**
 * How often a loaded battery looks for a ship, each in its turn: there are a
 * hundred of them late in a game, and a ship is under the guns for longer.
 */
const LOOKOUT_TICKS = 3;

/**
 * SovNation coastal battery: a gun on the shore. It shells the enemy ships
 * that come into the strip of water along the coast it defends
 * (game/CoastalToll.ts), one every COASTAL_BATTERY_RELOAD_TICKS, each in its
 * turn: a boat in front is no shield for a fleet. However many batteries line
 * a coast or face each other across a strait, a ship takes no more than one
 * shell in that time: ten of them close a passage no more than one does. A
 * submerged submarine can't be targeted. Its wall (landing losses) is applied
 * by TransportShipExecution.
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
    const loaded = this.lastShot + COASTAL_BATTERY_RELOAD_TICKS;
    if (ticks < loaded) {
      this.mg.rest(this, loaded);
      return;
    }
    const since = (ticks + battery.id()) % LOOKOUT_TICKS;
    // From one look to the next.
    this.mg.rest(this, ticks + LOOKOUT_TICKS - since);
    if (since !== 0) return;
    const target = this.findTarget(ticks);
    if (target === null) return;
    this.lastShot = ticks;
    target.noteCoastalShell();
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

  /** The one left alone the longest; of several, a boat, then the closest. */
  private findTarget(ticks: number): Unit | null {
    let best: Unit | null = null;
    let bestShelledAt = Infinity;
    let bestPriority = Infinity;
    let bestDist = Infinity;
    for (const { unit, distSquared } of this.mg.nearbyUnits(
      this.battery.tile(),
      coastalBatteryRange(this.battery.level()) + COASTAL_STRIP_WIDTH,
      TARGETS,
    )) {
      if (!unit.isActive()) continue;
      if (unit.type() === UnitType.Submarine && !unit.isTargetable()) continue;
      const shelledAt = unit.coastalShellAt();
      if (ticks - shelledAt < COASTAL_BATTERY_RELOAD_TICKS) continue;
      const priority = unit.type() === UnitType.TransportShip ? 0 : 1;
      if (
        (best === null ||
          shelledAt < bestShelledAt ||
          (shelledAt === bestShelledAt &&
            (priority < bestPriority ||
              (priority === bestPriority && distSquared < bestDist)))) &&
        (inSightsOf(this.mg, this.battery, unit) || this.firesBackAt(unit))
      ) {
        best = unit;
        bestShelledAt = shelledAt;
        bestPriority = priority;
        bestDist = distSquared;
      }
    }
    return best;
  }

  /** A ship that shells the land gives itself away, however far off it is. */
  private firesBackAt(ship: Unit): boolean {
    return (
      this.mg.ticks() - ship.firedAshoreAt() < RETURN_FIRE_TICKS &&
      reachesBack(this.mg, this.battery, ship.tile()) &&
      areFoesAtSea(this.mg, this.battery.owner(), ship.owner())
    );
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
