import { TileRef } from "@sovnation/engine-api/game/GameMap";
import { MessageType } from "@sovnation/engine-api/game/GameTypes";
import {
  zFinite,
  zPlayerRef,
  zTile,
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
 * SovNation "move the army" (key G): `troops` worth of the mass at rest (as
 * a share of the player's troops, taken from every cell in proportion)
 * flows over the player's own land to `targetTile`. Near a border, or on a
 * neighbour, it wraps the nearest stretch of border (see ArmyField). It
 * never creates troops and never makes units.
 */
export class ArmyExecution implements Execution {
  constructor(
    private owner_: Player,
    private targetTile: TileRef,
    private troops: number,
  ) {}

  init(mg: Game, _ticks: number): void {
    const field = armyField(mg);
    if (field === null || !this.owner_.isAlive()) return;
    if (!mg.isValidRef(this.targetTile)) return;
    const pool = this.owner_.troops();
    if (!(this.troops > 0) || pool <= 0) return;
    const share = Math.min(1, this.troops / pool);
    if (!field.orderMove(this.owner_, this.targetTile, share)) {
      mg.displayMessage(
        "events_display.army_unreachable",
        MessageType.ATTACK_FAILED,
        this.owner_.id(),
      );
    }
  }

  tick(_ticks: number): void {}

  owner(): Player {
    return this.owner_;
  }

  isActive(): boolean {
    return false;
  }

  activeDuringSpawnPhase(): boolean {
    return false;
  }

  snapshot(w: SnapshotWriter): ExecRecord {
    return ArmyExecutionSnapshot.write({
      owner: w.player(this.owner_),
      targetTile: this.targetTile,
      troops: this.troops,
    });
  }

  restoreSnapshot(s: ArmyState, r: SnapshotReader): void {
    this.owner_ = r.player(s.owner);
    this.targetTile = s.targetTile;
    this.troops = s.troops;
  }
}

const ArmyStateSchema = z.object({
  owner: zPlayerRef(),
  targetTile: zTile(),
  troops: zFinite(),
});
type ArmyState = z.infer<typeof ArmyStateSchema>;

export const ArmyExecutionSnapshot = execSnapshotType({
  name: "Army",
  version: 2,
  schema: ArmyStateSchema,
  // Version 1 was a marching army unit; it comes back as the order alone.
  migrations: {
    1: (d: { owner: number; targetTile: number; troops: number }) => ({
      owner: d.owner,
      targetTile: d.targetTile,
      troops: d.troops,
    }),
  },
  cls: () => ArmyExecution,
});
