import { GameType, UnitType } from "@sovnation/engine-api/game/GameTypes";
import { readSnapshotHeader } from "@sovnation/engine/snapshot/GameSnapshot";
import fs from "fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { READY_GAMES } from "../src/client/cheats/ReadyGames";
import { restoreScriptedRunner, scriptedGameStart } from "./util/ScriptedGame";

/**
 * The games the solo test panel opens at a given minute. One that no longer
 * opens is made again: npx tsx scripts/sovnation/readyGames.ts
 */
describe.each(READY_GAMES)("the ready game of minute $minute", (ready) => {
  const snapshot = new Uint8Array(
    gunzipSync(fs.readFileSync(`resources/${ready.file}`)),
  );

  it("opens on a solid country, at its minute, and goes on", async () => {
    const header = readSnapshotHeader(snapshot);
    // What the client asks of a saved game (SinglePlayerModal).
    expect(header.gameConfig.gameType).toBe(GameType.Singleplayer);
    expect(header.humans).toHaveLength(1);

    const start = scriptedGameStart();
    start.config = header.gameConfig;
    const runner = await restoreScriptedRunner(
      "../../../resources/maps/world4000",
      start,
      snapshot,
    );
    const { game } = runner;
    expect(game.elapsedGameSeconds()).toBeCloseTo(ready.minute * 60, 0);

    const me = game.playerByClientID(header.humans[0].clientID)!;
    expect(me.isAlive()).toBe(true);
    expect(me.units(UnitType.Port).length).toBeGreaterThan(0);
    const rank = game
      .players()
      .filter((p) => p.numTilesOwned() > me.numTilesOwned()).length;
    expect(rank).toBeLessThan(5);
    // Nothing of the way there is left on.
    expect(game.config().cheats() ?? {}).toEqual({});

    for (let turnNumber = 0; turnNumber < 20; turnNumber++) {
      runner.addTurn({ turnNumber, intents: [] });
      expect(runner.executeNextTick()).toBe(true);
    }
    expect(game.getWinner()).toBeNull();
  });
});
