import { HARVEST_GOLD, harvestDay } from "@sovnation/engine-lib/game/Harvest";
import { YEAR_TICKS, yearTickAt } from "@sovnation/engine-lib/game/Seasons";
import { zInt, zRef } from "@sovnation/engine-lib/snapshot/SnapshotType";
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
  /** Whose harvest waits (a small id) since the farm was off, or its country
   *  under arms, on that day; 0: nobody's. */
  private owed = 0;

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
    if (this.owed !== 0) this.bringInLate();
    if (this.day < 0) this.day = harvestDay(mg.map(), farm.tile(), farm.id());
    const wait = this.day - yearTickAt(ticks, mg.config().seasonShift());
    if (wait !== 0) {
      // While corn waits, each tick may be the one that brings it in.
      if (this.owed !== 0) return;
      mg.rest(this, ticks + (wait < 0 ? wait + YEAR_TICKS : wait));
      return;
    }
    // Ruined this year, it grows again for the next.
    if (ruinedHarvests(mg).delete(farm.id())) return;
    const struck = farm.isDisabled() || farm.struckEnd() > ticks;
    // Being built, or changing hands: it is nobody's this year.
    if (farm.isUnderConstruction() && !struck) return;
    if (struck || farm.owner().levied() !== null) {
      this.owed = farm.owner().smallID();
    } else this.bringIn();
  }

  /** The corn waits for the lights, or for the men to be back. */
  private bringInLate(): void {
    const { farm } = this;
    if (farm.owner().smallID() === this.owed) {
      if (farm.isUnderConstruction() || farm.owner().levied() !== null) return;
      this.bringIn();
    }
    this.owed = 0;
  }

  private bringIn(): void {
    const { farm } = this;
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
      ...(this.owed !== 0 && { owed: this.owed }),
    });
  }

  restoreSnapshot(s: FarmState, r: SnapshotReader): void {
    this.active = s.active;
    this.mg = r.game;
    this.farm = r.unit(s.farm);
    // The constructor did not run: looked up again at the next tick.
    this.day = -1;
    this.owed = s.owed ?? 0;
  }
}

const FarmStateSchema = z.object({
  active: z.boolean(),
  farm: zRef(),
  // Absent when no harvest waits.
  owed: zInt().optional(),
});
type FarmState = z.infer<typeof FarmStateSchema>;

export const FarmExecutionSnapshot = execSnapshotType({
  name: "Farm",
  version: 1,
  schema: FarmStateSchema,
  cls: () => FarmExecution,
});
