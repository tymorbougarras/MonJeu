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
 * SovNation resource site (oil well, mine, plantation…). Its income lives in
 * EngineConfig.goldAdditionRate (resourceIncome); this execution only
 * tracks the site's lifetime, like the other structures.
 */
export class ResourceSiteExecution implements Execution {
  private active = true;
  private mg: Game | null = null;

  constructor(private site: Unit) {}

  init(mg: Game, _ticks: number): void {
    this.mg = mg;
  }

  tick(_ticks: number): void {
    if (this.site.isActive()) this.mg?.rest(this, Infinity);
    else this.active = false;
  }

  isActive(): boolean {
    return this.active;
  }

  activeDuringSpawnPhase(): boolean {
    return false;
  }

  snapshot(w: SnapshotWriter): ExecRecord {
    return ResourceSiteSnapshot.write({
      active: this.active,
      site: w.unit(this.site),
    });
  }

  restoreSnapshot(s: ResourceSiteState, r: SnapshotReader): void {
    this.active = s.active;
    this.mg = r.game;
    this.site = r.unit(s.site);
  }
}

const ResourceSiteStateSchema = z.object({ active: z.boolean(), site: zRef() });
type ResourceSiteState = z.infer<typeof ResourceSiteStateSchema>;

export const ResourceSiteSnapshot = execSnapshotType({
  name: "ResourceSite",
  version: 1,
  schema: ResourceSiteStateSchema,
  cls: () => ResourceSiteExecution,
});
