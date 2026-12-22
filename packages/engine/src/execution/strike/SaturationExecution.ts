import { TileRef } from "@sovnation/engine-api/game/GameMap";
import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import { zInt, zPlayerRef } from "@sovnation/engine-lib/snapshot/SnapshotType";
import { z } from "zod";
import { Execution, Game, Player } from "../../game/Game";
import { UniversalPathFinding } from "../../pathfinding/PathFinder";
import { execSnapshotType } from "../../snapshot/ExecutionSnapshot";
import type {
  ExecRecord,
  SnapshotReader,
  SnapshotWriter,
} from "../../snapshot/SnapshotContext";
import { NukeExecution } from "../NukeExecution";

/** Most atom bombs of one saturation. */
export const SATURATION_MAX = 8;

/**
 * Atom bombs from several silos on one spot, the nearest silos waiting so
 * that all of them fall together: a launcher that could stop them one after
 * the other lets most of them through. Several launchers, well spread, are
 * the answer. Each bomb is paid for, and reloads its silo, as usual.
 */
export class SaturationExecution implements Execution {
  constructor(
    private attacker: Player,
    private dst: TileRef,
    private amount: number,
  ) {}

  init(mg: Game, _ticks: number): void {
    if (!mg.isValidRef(this.dst)) return;
    // The order in which the bombs take their silos (Player.nukeSpawn).
    const flights: number[] = [];
    const path = UniversalPathFinding.Parabola(mg, {
      increment: mg.config().nukeSpeed(UnitType.AtomBomb),
      directionUp: true,
    });
    const silos = this.attacker
      .units(UnitType.MissileSilo)
      .filter(
        (s) => s.isActive() && !s.isUnderConstruction() && !s.isInCooldown(),
      )
      .sort(
        (a, b) =>
          mg.manhattanDist(a.tile(), this.dst) -
          mg.manhattanDist(b.tile(), this.dst),
      );
    for (const silo of silos) {
      const loaded = silo.level() - silo.missileTimerQueue().length;
      const ticks = path.findPath(silo.tile(), this.dst)?.length ?? 0;
      for (let i = 0; i < loaded; i++) flights.push(ticks);
    }
    const count = Math.min(this.amount, SATURATION_MAX, flights.length);
    const longest = Math.max(0, ...flights.slice(0, count));
    for (let i = 0; i < count; i++) {
      mg.addExecution(
        new NukeExecution(
          UnitType.AtomBomb,
          this.attacker,
          this.dst,
          null,
          -1,
          longest - flights[i],
        ),
      );
    }
  }

  tick(_ticks: number): void {}

  isActive(): boolean {
    return false;
  }

  activeDuringSpawnPhase(): boolean {
    return false;
  }

  snapshot(w: SnapshotWriter): ExecRecord {
    return SaturationSnapshot.write({
      attacker: w.player(this.attacker),
      dst: this.dst,
      amount: this.amount,
    });
  }

  restoreSnapshot(s: SaturationState, r: SnapshotReader): void {
    this.attacker = r.player(s.attacker);
    this.dst = s.dst;
    this.amount = s.amount;
  }
}

const SaturationStateSchema = z.object({
  attacker: zPlayerRef(),
  // Unvalidated until init() checks it.
  dst: zInt(),
  amount: zInt(),
});
type SaturationState = z.infer<typeof SaturationStateSchema>;

export const SaturationSnapshot = execSnapshotType({
  name: "Saturation",
  version: 1,
  schema: SaturationStateSchema,
  cls: () => SaturationExecution,
});
