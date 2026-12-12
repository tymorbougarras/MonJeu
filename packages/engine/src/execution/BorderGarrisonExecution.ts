import { MessageType } from "@sovnation/engine-api/game/GameTypes";
import {
  zFinite,
  zPlayerRef,
} from "@sovnation/engine-lib/snapshot/SnapshotType";
import { z } from "zod";
import { armyField } from "../game/ArmyField";
import { Execution, Game, Player } from "../game/Game";
import { execSnapshotType } from "../snapshot/ExecutionSnapshot";
import type {
  ExecRecord,
  SnapshotReader,
  SnapshotWriter,
} from "../snapshot/SnapshotContext";

/**
 * SovNation "spread on the borders": `troops` worth of the mass at rest
 * (as a share of the player's troops) flows to the nearest border of each
 * cell: borders with other countries first, then the wilderness, then
 * allies, and coasts only when there is no land border (see ArmyField).
 */
export class BorderGarrisonExecution implements Execution {
  constructor(
    private owner: Player,
    private troops: number,
  ) {}

  init(mg: Game, _ticks: number): void {
    const field = armyField(mg);
    if (field === null || !this.owner.isAlive()) return;
    const pool = this.owner.troops();
    if (!(this.troops >= 1) || pool <= 0) return;
    if (!field.orderSpread(this.owner, Math.min(1, this.troops / pool))) {
      mg.displayMessage(
        "events_display.army_no_border",
        MessageType.ATTACK_FAILED,
        this.owner.id(),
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
    return BorderGarrisonSnapshot.write({
      owner: w.player(this.owner),
      troops: this.troops,
    });
  }

  restoreSnapshot(s: BorderGarrisonState, r: SnapshotReader): void {
    this.owner = r.player(s.owner);
    this.troops = s.troops;
  }
}

const BorderGarrisonStateSchema = z.object({
  owner: zPlayerRef(),
  troops: zFinite(),
});
type BorderGarrisonState = z.infer<typeof BorderGarrisonStateSchema>;

export const BorderGarrisonSnapshot = execSnapshotType({
  name: "BorderGarrison",
  version: 1,
  schema: BorderGarrisonStateSchema,
  cls: () => BorderGarrisonExecution,
});
