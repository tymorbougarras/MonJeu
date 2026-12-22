import { PlayerID } from "@sovnation/engine-api/game/GameTypes";
import { zPlayerRef } from "@sovnation/engine-lib/snapshot/SnapshotType";
import { z } from "zod";
import { Execution, Game, Player } from "../../game/Game";
import { offerPeace } from "../../game/Peace";
import { execSnapshotType } from "../../snapshot/ExecutionSnapshot";
import type {
  ExecRecord,
  SnapshotReader,
  SnapshotWriter,
} from "../../snapshot/SnapshotContext";

/** SovNation: a player offers peace to a country they are at war with. */
export class PeaceOfferExecution implements Execution {
  constructor(
    private requestor: Player,
    private recipientID: PlayerID,
  ) {}

  init(mg: Game, _ticks: number): void {
    if (!mg.hasPlayer(this.recipientID)) return;
    const recipient = mg.player(this.recipientID);
    if (recipient !== this.requestor) offerPeace(mg, this.requestor, recipient);
  }

  tick(_ticks: number): void {}

  isActive(): boolean {
    return false;
  }

  activeDuringSpawnPhase(): boolean {
    return false;
  }

  snapshot(w: SnapshotWriter): ExecRecord {
    return PeaceOfferSnapshot.write({
      requestor: w.player(this.requestor),
      recipientID: this.recipientID,
    });
  }

  restoreSnapshot(s: PeaceOfferState, r: SnapshotReader): void {
    this.requestor = r.player(s.requestor);
    this.recipientID = s.recipientID;
  }
}

const PeaceOfferStateSchema = z.object({
  requestor: zPlayerRef(),
  recipientID: z.string(),
});
type PeaceOfferState = z.infer<typeof PeaceOfferStateSchema>;

export const PeaceOfferSnapshot = execSnapshotType({
  name: "PeaceOffer",
  version: 1,
  schema: PeaceOfferStateSchema,
  cls: () => PeaceOfferExecution,
});
