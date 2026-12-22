import { TileRef } from "@sovnation/engine-api/game/GameMap";
import { PlayerID, PlayerType } from "@sovnation/engine-api/game/GameTypes";
import { GameID } from "@sovnation/engine-api/Schemas";
import { zTile } from "@sovnation/engine-lib/snapshot/SnapshotType";
import { z } from "zod";
import { Execution, Game } from "../game/Game";
import { execSnapshotType } from "../snapshot/ExecutionSnapshot";
import type { ExecRecord, SnapshotReader } from "../snapshot/SnapshotContext";
import { SpawnExecution } from "./SpawnExecution";
import { getSpawnTiles } from "./Util";

/** Where a player's own country stands, for the players who play one. */
export interface PlayerHome {
  player: PlayerID;
  tile: TileRef;
}

/** How far from their country's spot a late player may land (tiles). */
const HOME_RADIUS = 60;
const HOME_STEP = 4;

/**
 * Ends the choice of a starting place when its time is up. SovNation: a human
 * who has not chosen by then is given a place, their own country's if they
 * play one. A slow PC may still be loading the map, and a player without a
 * place is out of the game for good.
 */
export class SpawnTimerExecution implements Execution {
  private mg: Game;

  constructor(
    // Seeds the random places, as for every other spawn.
    private gameID: GameID,
    private homes: readonly PlayerHome[] = [],
  ) {}

  init(mg: Game): void {
    this.mg = mg;
  }

  tick(ticks: number): void {
    if (this.mg.ticks() > this.mg.config().numSpawnPhaseTurns()) {
      this.placeLatePlayers(ticks);
      this.mg.endSpawnPhase();
    }
  }

  private placeLatePlayers(ticks: number): void {
    for (const player of this.mg.allPlayers()) {
      if (player.type() !== PlayerType.Human || player.hasSpawned()) continue;
      // Run here rather than queued: a choice made on the last tick comes
      // after it, and moves the player where they asked.
      const spawn = new SpawnExecution(
        this.gameID,
        player.info(),
        this.nearHome(player.id()),
      );
      spawn.init(this.mg, ticks);
      spawn.tick(ticks);
    }
  }

  /** The free ground nearest to the player's own country, if any. */
  private nearHome(player: PlayerID): TileRef | undefined {
    const home = this.homes.find((h) => h.player === player)?.tile;
    if (home === undefined) return undefined;
    const x = this.mg.x(home);
    const y = this.mg.y(home);
    let best: TileRef | undefined;
    let bestDist = HOME_RADIUS * HOME_RADIUS + 1;
    for (let dy = -HOME_RADIUS; dy <= HOME_RADIUS; dy += HOME_STEP) {
      for (let dx = -HOME_RADIUS; dx <= HOME_RADIUS; dx += HOME_STEP) {
        const dist = dx * dx + dy * dy;
        if (dist >= bestDist || !this.mg.isValidCoord(x + dx, y + dy)) continue;
        const tile = this.mg.ref(x + dx, y + dy);
        if (getSpawnTiles(this.mg, tile, true) === null) continue;
        best = tile;
        bestDist = dist;
      }
    }
    return best;
  }

  isActive(): boolean {
    return this.mg.inSpawnPhase();
  }

  activeDuringSpawnPhase(): boolean {
    return true;
  }

  snapshot(): ExecRecord {
    return SpawnTimerExecutionSnapshot.write({
      initialized: this.mg !== undefined,
      gameID: this.gameID,
      homes: this.homes.map((h) => ({ ...h })),
    });
  }

  restoreSnapshot(s: SpawnTimerState, r: SnapshotReader): void {
    if (s.initialized) this.mg = r.game;
    this.gameID = s.gameID;
    this.homes = s.homes;
  }
}

const SpawnTimerStateSchema = z.object({
  initialized: z.boolean(),
  gameID: z.string(),
  homes: z.array(z.object({ player: z.string(), tile: zTile() })),
});
type SpawnTimerState = z.infer<typeof SpawnTimerStateSchema>;

export const SpawnTimerExecutionSnapshot = execSnapshotType({
  name: "SpawnTimer",
  version: 2,
  schema: SpawnTimerStateSchema,
  migrations: {
    // v1 left late players out; they get a random place.
    1: (d) => ({ ...d, gameID: "", homes: [] }),
  },
  cls: () => SpawnTimerExecution,
});
