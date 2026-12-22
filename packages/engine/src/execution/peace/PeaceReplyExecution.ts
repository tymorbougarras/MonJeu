import { PlayerID } from "@sovnation/engine-api/game/GameTypes";
import { zPlayerRef } from "@sovnation/engine-lib/snapshot/SnapshotType";
import { z } from "zod";
import { Execution, Game, Player } from "../../game/Game";
import { answerPeace } from "../../game/Peace";
import { execSnapshotType } from "../../snapshot/ExecutionSnapshot";
import type {
  ExecRecord,
  SnapshotReader,
  SnapshotWriter,
} from "../../snapshot/SnapshotContext";

/** SovNation: a player says yes or no to an offer of peace. */
export class PeaceReplyExecution implements Execution {
  constructor(
    private requestorID: PlayerID,
    private recipient: Player,
    private accept: boolean,
  ) {}

  init(mg: Game, _ticks: number): void {
    if (!mg.hasPlayer(this.requestorID)) return;
    const requestor = mg.player(this.requestorID);
    answerPeace(mg, requestor, this.recipient, this.accept);
  }

  tick(_ticks: number): void {}

  isActive(): boolean {
    return false;
  }

  activeDuringSpawnPhase(): boolean {
    return false;
  }

  snapshot(w: SnapshotWriter): ExecRecord {
    return PeaceReplySnapshot.write({
      requestorID: this.requestorID,
      recipient: w.player(this.recipient),
      accept: this.accept,
    });
  }

  restoreSnapshot(s: PeaceReplyState, r: SnapshotReader): void {
    this.requestorID = s.requestorID;
    this.recipient = r.player(s.recipient);
    this.accept = s.accept;
  }
}

const PeaceReplyStateSchema = z.object({
  requestorID: z.string(),
  recipient: zPlayerRef(),
  accept: z.boolean(),
});
type PeaceReplyState = z.infer<typeof PeaceReplyStateSchema>;

export const PeaceReplySnapshot = execSnapshotType({
  name: "PeaceReply",
  version: 1,
  schema: PeaceReplyStateSchema,
  cls: () => PeaceReplyExecution,
});
