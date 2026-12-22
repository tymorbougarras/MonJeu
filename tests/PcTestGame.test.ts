import { GameType } from "@sovnation/engine-api/game/GameTypes";
import { readSnapshotHeader } from "@sovnation/engine/snapshot/GameSnapshot";
import fs from "fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { restoreScriptedRunner, scriptedGameStart } from "./util/ScriptedGame";

/**
 * The late game that "Test my PC" runs (src/client/sovnation/PcTest.ts): a
 * scripted solo game on Earth, saved at its fiftieth minute.
 */
describe("the PC test's late game", () => {
  const snapshot = new Uint8Array(
    gunzipSync(fs.readFileSync("resources/pc-test/late-game.snap.gz")),
  );

  it("is a solo game with one player, as the client asks", () => {
    const header = readSnapshotHeader(snapshot);
    expect(header.gameConfig.gameType).toBe(GameType.Singleplayer);
    expect(header.humans).toHaveLength(1);
  });

  it("still opens, crowded, and goes on", async () => {
    const start = scriptedGameStart();
    start.config = readSnapshotHeader(snapshot).gameConfig;
    const runner = await restoreScriptedRunner(
      "../../../resources/maps/world4000",
      start,
      snapshot,
    );
    const { game } = runner;
    expect(game.players().length).toBeGreaterThan(50);
    expect(game.units().length).toBeGreaterThan(2000);
    const from = game.ticks();
    for (let turnNumber = 0; turnNumber < 20; turnNumber++) {
      runner.addTurn({ turnNumber, intents: [] });
      expect(runner.executeNextTick()).toBe(true);
    }
    expect(game.ticks()).toBe(from + 20);
    expect(game.getWinner()).toBeNull();
    // A whole late game: several seconds on a busy machine.
  }, 30_000);
});
