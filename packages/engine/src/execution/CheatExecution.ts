import { GameType, PlayerType } from "@sovnation/engine-api/game/GameTypes";
import type { SoloCheat } from "@sovnation/engine-lib/configuration/Config";
import { zPlayerRef } from "@sovnation/engine-lib/snapshot/SnapshotType";
import { z } from "zod";
import { Execution, Game, Player } from "../game/Game";
import { execSnapshotType } from "../snapshot/ExecutionSnapshot";
import type {
  ExecRecord,
  SnapshotReader,
  SnapshotWriter,
} from "../snapshot/SnapshotContext";

/** Gold one "gold" cheat adds. */
export const CHEAT_GOLD = 10_000_000n;
/**
 * Troops one "troops" cheat adds, on top of lifting the troop cap: the HUD
 * shows troops divided by ten (renderTroops), so this reads as +1M.
 */
export const CHEAT_TROOPS = 10_000_000;

/**
 * SovNation solo cheat code, for testing features without starting a new
 * game: typed in a solo game, it opens a panel whose buttons send these.
 * Only a solo game's human can use it; anywhere else it does nothing, so
 * nobody cheats in a game with friends.
 */
export class CheatExecution implements Execution {
  constructor(
    private player: Player,
    private cheat: SoloCheat,
  ) {}

  isActive(): boolean {
    return false;
  }

  activeDuringSpawnPhase(): boolean {
    return true;
  }

  init(game: Game, _ticks: number): void {
    if (
      game.config().gameConfig().gameType !== GameType.Singleplayer ||
      this.player.type() !== PlayerType.Human
    ) {
      return;
    }
    game.config().applySoloCheat(this.cheat);
    switch (this.cheat) {
      case "gold":
        this.player.addGold(CHEAT_GOLD);
        break;
      case "troops":
        this.player.addTroops(CHEAT_TROOPS);
        break;
      case "unlock":
      case "instant":
        break;
    }
  }

  tick(_ticks: number): void {}

  snapshot(w: SnapshotWriter): ExecRecord {
    return CheatExecutionSnapshot.write({
      player: w.player(this.player),
      cheat: this.cheat,
    });
  }

  restoreSnapshot(s: CheatState, r: SnapshotReader): void {
    this.player = r.player(s.player);
    this.cheat = s.cheat;
  }
}

const CheatStateSchema = z.object({
  player: zPlayerRef(),
  cheat: z.enum(["gold", "troops", "unlock", "instant"]),
});
type CheatState = z.infer<typeof CheatStateSchema>;

export const CheatExecutionSnapshot = execSnapshotType({
  name: "Cheat",
  version: 1,
  schema: CheatStateSchema,
  cls: () => CheatExecution,
});
