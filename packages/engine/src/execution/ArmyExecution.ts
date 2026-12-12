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
 * SovNation "move the army" (key G): `troops` of the mass at rest, nearest
 * `targetTile` first, walk over the player's own land to it. Near a border,
 * or on a neighbour, it wraps the nearest stretch of border; on the sea, it
 * gathers on the nearest coast (see ArmyField). With `grab` (G pressed
 * over the army), only the patch of the army within `grab` tiles of
 * `targetTile` sets off. With `follow` (G held down), the army already
 * marching to the last G turns toward `targetTile` instead (`troops` 0:
 * nobody joins it). It never creates troops and never makes units.
 */
export class ArmyExecution implements Execution {
  constructor(
    private owner_: Player,
    private targetTile: TileRef,
    private troops: number,
    private follow = false,
    private grab = 0,
    private release = false,
  ) {}

  init(mg: Game, _ticks: number): void {
    const field = armyField(mg);
    if (field === null || !this.owner_.isAlive()) return;
    if (!mg.isValidRef(this.targetTile)) return;
    if (!(this.troops >= 0) || this.owner_.troops() <= 0) return;
    if (!this.follow && this.troops === 0) return;
    const ok = field.orderMove(
      this.owner_,
      this.targetTile,
      this.troops,
      this.follow,
      this.grab,
      this.release,
    );
    if (!ok && !this.follow) {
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
      follow: this.follow,
      ...(this.grab > 0 ? { grab: this.grab } : {}),
      ...(this.release ? { release: true } : {}),
    });
  }

  restoreSnapshot(s: ArmyState, r: SnapshotReader): void {
    this.owner_ = r.player(s.owner);
    this.targetTile = s.targetTile;
    this.troops = s.troops;
    this.follow = s.follow ?? false;
    this.grab = s.grab ?? 0;
    this.release = s.release ?? false;
  }
}

const ArmyStateSchema = z.object({
  owner: zPlayerRef(),
  targetTile: zTile(),
  troops: zFinite(),
  follow: z.boolean().optional(),
  grab: zFinite().optional(),
  release: z.boolean().optional(),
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
