import { TileRef } from "@sovnation/engine-api/game/GameMap";
import { MessageType } from "@sovnation/engine-api/game/GameTypes";
import { ArmyHold, ArmyHoldSchema } from "@sovnation/engine-api/Schemas";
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
 * SovNation: orders to the army (game/ArmyField.ts). It never creates troops
 * and never makes units.
 *
 * With `hold`, key G (game/ArmyPull.ts): "grab" when it is pressed (the
 * troops flow to `targetTile`, more and more of them), "aim" when the cursor
 * moves away (those absorbed follow), "drop" when it is let go (they run
 * there, or attack) and "cancel" (they go back home).
 *
 * Without it, `troops` of the mass at rest, nearest `targetTile` first, walk
 * over the player's own land to it and stay there: the nations' order.
 */
export class ArmyExecution implements Execution {
  constructor(
    private owner_: Player,
    private targetTile: TileRef,
    private troops: number,
    private hold: ArmyHold | null = null,
  ) {}

  init(mg: Game, _ticks: number): void {
    const field = armyField(mg);
    if (field === null || !this.owner_.isAlive()) return;
    if (!mg.isValidRef(this.targetTile)) return;
    if (this.owner_.troops() <= 0) return;
    let ok = true;
    switch (this.hold) {
      case "grab":
        ok = field.pull.grab(this.owner_, this.targetTile);
        break;
      case "aim":
        field.pull.aim(this.owner_, this.targetTile);
        break;
      case "drop":
        field.pull.drop(this.owner_, this.targetTile);
        break;
      case "cancel":
        field.pull.cancel(this.owner_);
        break;
      default:
        if (!(this.troops > 0)) return;
        ok = field.orderMove(this.owner_, this.targetTile, this.troops);
    }
    if (!ok) {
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
      ...(this.hold !== null ? { hold: this.hold } : {}),
    });
  }

  restoreSnapshot(s: ArmyState, r: SnapshotReader): void {
    this.owner_ = r.player(s.owner);
    this.targetTile = s.targetTile;
    this.troops = s.troops;
    this.hold = s.hold ?? null;
  }
}

const ArmyStateSchema = z.object({
  owner: zPlayerRef(),
  targetTile: zTile(),
  troops: zFinite(),
  hold: ArmyHoldSchema.optional(),
});
type ArmyState = z.infer<typeof ArmyStateSchema>;

/** What versions 1 and 2 kept that still means something. */
type OldArmyState = { owner: number; targetTile: number; troops: number };

export const ArmyExecutionSnapshot = execSnapshotType({
  name: "Army",
  version: 3,
  schema: ArmyStateSchema,
  migrations: {
    // Version 1 was a marching army unit; it comes back as the order alone.
    1: (d: OldArmyState) => ({
      owner: d.owner,
      targetTile: d.targetTile,
      troops: d.troops,
    }),
    // Version 2 had an older key G (a part of the army that followed the
    // cursor): it comes back as a plain order.
    2: (d: OldArmyState) => ({
      owner: d.owner,
      targetTile: d.targetTile,
      troops: d.troops,
    }),
  },
  cls: () => ArmyExecution,
});
