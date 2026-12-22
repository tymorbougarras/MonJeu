import type { InfluenceOrder } from "@sovnation/engine-api/game/Influences";
import { INFLUENCE_KINDS } from "@sovnation/engine-api/game/Influences";
import {
  zFinite,
  zInt,
  zPlayerRef,
} from "@sovnation/engine-lib/snapshot/SnapshotType";
import { z } from "zod";
import { Execution, Game, Player } from "../game/Game";
import {
  aimInfluence,
  influencesOnPerson,
  orderInfluence,
  say,
  stopInfluence,
} from "../game/influence/Influence";
import { execSnapshotType } from "../snapshot/ExecutionSnapshot";
import type {
  ExecRecord,
  SnapshotReader,
  SnapshotWriter,
} from "../snapshot/SnapshotContext";

/** SovNation: `author` orders something done in the shadows (Influence.ts). */
export class InfluenceExecution implements Execution {
  private order: InfluenceOrder;

  constructor(
    private author: Player,
    order: InfluenceOrder,
    /** From the test panel: costs nothing. */
    private free = false,
    /**
     * A nation's order: how many may be on the same person at once. Several
     * nations decide in the same tick, so it is looked at again here.
     */
    private atMost: number | null = null,
  ) {
    const { kind, target, tile, gold } = order;
    this.order = { kind, target, tile, gold };
  }

  init(mg: Game, _ticks: number): void {
    const { author, order } = this;
    if (this.atMost !== null) {
      const { target } = aimInfluence(mg, author, order, this.free);
      if (influencesOnPerson(mg, target) >= this.atMost) return;
    }
    const { block } = orderInfluence(mg, author, order, this.free);
    // The screen refuses it first: this is for what changed in between.
    if (block !== null) say(mg, author, `influence_refused_${block}`);
  }

  tick(_ticks: number): void {}

  isActive(): boolean {
    return false;
  }

  activeDuringSpawnPhase(): boolean {
    return false;
  }

  snapshot(w: SnapshotWriter): ExecRecord {
    return InfluenceExecutionSnapshot.write({
      author: w.player(this.author),
      order: { ...this.order },
      free: this.free,
      atMost: this.atMost,
    });
  }

  restoreSnapshot(s: InfluenceExecutionState, r: SnapshotReader): void {
    this.author = r.player(s.author);
    this.order = s.order;
    this.free = s.free;
    this.atMost = s.atMost;
  }
}

const InfluenceExecutionStateSchema = z.object({
  author: zPlayerRef(),
  order: z.object({
    kind: z.enum(INFLUENCE_KINDS),
    target: z.string().nullable(),
    // Not looked at yet: it may be off the map.
    tile: zInt().nullable(),
    gold: zFinite(),
  }),
  free: z.boolean(),
  atMost: zInt().nullable(),
});
type InfluenceExecutionState = z.infer<typeof InfluenceExecutionStateSchema>;

export const InfluenceExecutionSnapshot = execSnapshotType({
  name: "Influence",
  version: 1,
  schema: InfluenceExecutionStateSchema,
  cls: () => InfluenceExecution,
});

/** SovNation: `author` sends their mercenaries away before the end. */
export class StopInfluenceExecution implements Execution {
  constructor(
    private author: Player,
    private influenceID: number,
  ) {}

  init(mg: Game, _ticks: number): void {
    stopInfluence(mg, this.author, this.influenceID);
  }

  tick(_ticks: number): void {}

  isActive(): boolean {
    return false;
  }

  activeDuringSpawnPhase(): boolean {
    return false;
  }

  snapshot(w: SnapshotWriter): ExecRecord {
    return StopInfluenceSnapshot.write({
      author: w.player(this.author),
      influenceID: this.influenceID,
    });
  }

  restoreSnapshot(s: StopInfluenceState, r: SnapshotReader): void {
    this.author = r.player(s.author);
    this.influenceID = s.influenceID;
  }
}

const StopInfluenceStateSchema = z.object({
  author: zPlayerRef(),
  influenceID: zInt(),
});
type StopInfluenceState = z.infer<typeof StopInfluenceStateSchema>;

export const StopInfluenceSnapshot = execSnapshotType({
  name: "StopInfluence",
  version: 1,
  schema: StopInfluenceStateSchema,
  cls: () => StopInfluenceExecution,
});
