import { HARVEST_GOLD, harvestDay } from "@sovnation/engine-lib/game/Harvest";
import { YEAR_TICKS, yearTickAt } from "@sovnation/engine-lib/game/Seasons";
import { zRef } from "@sovnation/engine-lib/snapshot/SnapshotType";
import { z } from "zod";
import { Execution, Game, Unit } from "../game/Game";
import { ruinedHarvests } from "../game/WorldEventState";
import { execSnapshotType } from "../snapshot/ExecutionSnapshot";
import type {
  ExecRecord,
  SnapshotReader,
  SnapshotWriter,
} from "../snapshot/SnapshotContext";

/**
 * SovNation farm. Its effect on the army lives in Config.troopIncreaseRate
 * (farms speed up troop regrowth, cities raise the cap); this execution
 * brings in its harvest, once a year in a game with seasons (Harvest.ts).
 */
export class FarmExecution implements Execution {
  private active = true;
  private mg: Game | null = null;
  /** The tick of the year of its harvest, once looked up. */
  private day = -1;

  constructor(private farm: Unit) {}

  init(mg: Game, _ticks: number): void {
    this.mg = mg;
  }

  tick(ticks: number): void {
    const { farm, mg } = this;
    if (!farm.isActive()) {
      this.active = false;
      return;
    }
    if (mg === null) return;
    if (!mg.config().seasons()) {
      mg.rest(this, Infinity);
      return;
    }
    if (this.day < 0) this.day = harvestDay(mg.map(), farm.tile(), farm.id());
    const wait = this.day - yearTickAt(ticks, mg.config().seasonShift());
    if (wait !== 0) {
      mg.rest(this, ticks + (wait < 0 ? wait + YEAR_TICKS : wait));
      return;
    }
    // Ruined this year, it grows again for the next.
    if (ruinedHarvests(mg).delete(farm.id())) return;
    if (farm.isUnderConstruction() || farm.isDisabled()) return;
    farm.owner().addGold(BigInt(HARVEST_GOLD * farm.level()), farm.tile());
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
    this.mg = r.game;
    this.farm = r.unit(s.farm);
    // The constructor did not run: looked up again at the next tick.
    this.day = -1;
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
