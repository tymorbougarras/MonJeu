import { TileRef } from "@sovnation/engine-api/game/GameMap";
import { MessageType, UnitType } from "@sovnation/engine-api/game/GameTypes";
import { canLandOn } from "@sovnation/engine-lib/game/Continents";
import {
  BOMB_SPREAD,
  readyBombers,
} from "@sovnation/engine-lib/game/StrikeRules";
import { worldEventFlagAt } from "@sovnation/engine-lib/game/WorldEvents";
import { zInt, zPlayerRef } from "@sovnation/engine-lib/snapshot/SnapshotType";
import { z } from "zod";
import { Execution, Game, Player } from "../../game/Game";
import { isGrounded } from "../../game/influence/Embargo";
import { worldEvents } from "../../game/WorldEventState";
import { execSnapshotType } from "../../snapshot/ExecutionSnapshot";
import type {
  ExecRecord,
  SnapshotReader,
  SnapshotWriter,
} from "../../snapshot/SnapshotContext";
import { iceTargets, strikeTarget, strikeTargets } from "../strike/Strike";

/**
 * Sends every bomber that is ready and in range at an enemy spot. Each takes
 * a building of its own near it, nearest first; those left over bomb the
 * troops on the spot itself. Across an ocean it takes a carrier near it, as
 * for any attack (engine-lib/game/Continents.ts).
 */
export class BombRunExecution implements Execution {
  constructor(
    private attacker: Player,
    private dst: TileRef,
    /** Most bombers to send. */
    private most: number = Infinity,
  ) {}

  init(mg: Game, ticks: number): void {
    const attacker = this.attacker;
    const victim = strikeTarget(mg, attacker, this.dst);
    // SovNation: on the ice of a frozen sea, they open a way for ships.
    if (
      victim === null &&
      !(mg.isValidRef(this.dst) && mg.isSolidIce(this.dst))
    ) {
      return;
    }
    const refuse = (message: string) =>
      mg.displayMessage(message, MessageType.ATTACK_FAILED, attacker.id());
    if (isGrounded(mg, attacker)) {
      refuse("events_display.grounded_bombers");
      return;
    }
    if (victim !== null && !canLandOn(mg, attacker, this.dst)) {
      refuse("events_display.needs_carrier");
      return;
    }
    const events = worldEvents(mg);
    const loaded = readyBombers(
      mg,
      attacker.units(UnitType.Bomber),
      this.dst,
      (b) => b.targetUnit(),
    );
    const grounded = (tile: TileRef) =>
      worldEventFlagAt(mg, events, tile, ticks, "groundsAir");
    const ready = loaded.filter((b) => !grounded(b.tile()));
    if (ready.length === 0 || grounded(this.dst)) {
      refuse(
        loaded.length === 0
          ? "events_display.no_bomber_ready"
          : "events_display.airlift_grounded",
      );
      return;
    }
    const wing = ready.slice(0, Math.min(ready.length, this.most));
    if (victim === null) {
      const holes = iceTargets(mg, this.dst, wing.length);
      wing.forEach((bomber, i) => bomber.setTargetTile(holes[i]));
      return;
    }
    const targets = strikeTargets(mg, victim, this.dst, BOMB_SPREAD, false);
    mg.wars().hostile(attacker, victim, ticks);
    wing.forEach((bomber, i) => {
      bomber.setTargetTile(targets[i]?.tile() ?? this.dst);
    });
    mg.displayMessage(
      "events_display.bombers_incoming",
      MessageType.NAVAL_INVASION_INBOUND,
      victim.id(),
      undefined,
      { name: attacker.displayName(), count: wing.length },
      wing[0].id(),
      attacker.id(),
      this.dst,
    );
  }

  tick(_ticks: number): void {}

  isActive(): boolean {
    return false;
  }

  activeDuringSpawnPhase(): boolean {
    return false;
  }

  snapshot(w: SnapshotWriter): ExecRecord {
    return BombRunSnapshot.write({
      attacker: w.player(this.attacker),
      dst: this.dst,
      most: Number.isFinite(this.most) ? this.most : null,
    });
  }

  restoreSnapshot(s: BombRunState, r: SnapshotReader): void {
    this.attacker = r.player(s.attacker);
    this.dst = s.dst;
    this.most = s.most ?? Infinity;
  }
}

const BombRunStateSchema = z.object({
  attacker: zPlayerRef(),
  // Unvalidated until init() checks it.
  dst: zInt(),
  most: zInt().nullable(),
});
type BombRunState = z.infer<typeof BombRunStateSchema>;

export const BombRunSnapshot = execSnapshotType({
  name: "BombRun",
  version: 1,
  schema: BombRunStateSchema,
  cls: () => BombRunExecution,
});
