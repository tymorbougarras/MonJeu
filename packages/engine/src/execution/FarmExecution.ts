import { zRef } from "@sovnation/engine-lib/snapshot/SnapshotType";
import { z } from "zod";
import { Execution, Game, Unit } from "../game/Game";
import { execSnapshotType } from "../snapshot/ExecutionSnapshot";
import type {
  ExecRecord,
  SnapshotReader,
  SnapshotWriter,
} from "../snapshot/SnapshotContext";

/**
 * SovNation farm. Its effect lives in Config.troopIncreaseRate (farms speed
 * up troop regrowth, cities raise the cap); this execution only tracks the
 * farm's lifetime, like the other structures.
 */
export class FarmExecution implements Execution {
  private active = true;

  constructor(private farm: Unit) {}

  init(_mg: Game, _ticks: number): void {}

  tick(_ticks: number): void {
    if (!this.farm.isActive()) this.active = false;
  }

  isActive(): boolean {
    return this.active;
  }

  activeDuringSpawnPhase(): boolean {
    return false;
  }

  snapshot(w: SnapshotWriter): ExecRecord {
    return FarmExecutionSnapshot.write({
      active: this.active,
      farm: w.unit(this.farm),
    });
  }

  restoreSnapshot(s: FarmState, r: SnapshotReader): void {
    this.active = s.active;
    this.farm = r.unit(s.farm);
  }
}

const FarmStateSchema = z.object({ active: z.boolean(), farm: zRef() });
type FarmState = z.infer<typeof FarmStateSchema>;

export const FarmExecutionSnapshot = execSnapshotType({
  name: "Farm",
  version: 1,
  schema: FarmStateSchema,
  cls: () => FarmExecution,
});
