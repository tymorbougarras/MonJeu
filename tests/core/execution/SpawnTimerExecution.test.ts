import {
  GameMapSize,
  GameMapType,
  GameType,
  PlayerInfo,
  PlayerType,
} from "@sovnation/engine-api/game/GameTypes";
import { SpawnExecution } from "@sovnation/engine/execution/SpawnExecution";
import { SpawnTimerExecution } from "@sovnation/engine/execution/SpawnTimerExecution";
import { Game } from "@sovnation/engine/game/Game";
import { GameImpl } from "@sovnation/engine/game/GameImpl";
import { describe, expect, test } from "vitest";
import {
  createScriptedRunner,
  restoreScriptedRunner,
  scriptedGameStart,
} from "../../util/ScriptedGame";
import { setup } from "../../util/Setup";

function human(name: string): PlayerInfo {
  return new PlayerInfo(name, PlayerType.Human, `c_${name}`, `p_${name}`);
}

function lobby(players: PlayerInfo[]): Promise<Game> {
  const rules = { gameType: GameType.Private };
  return setup("big_plains", rules, players, undefined, undefined, false);
}

function untilStart(game: Game): void {
  for (let i = 0; game.inSpawnPhase(); i++) {
    expect(i).toBeLessThan(game.config().numSpawnPhaseTurns() + 5);
    game.executeNextTick();
  }
}

// SovNation: a player whose PC was still loading used to be out for good.
describe("the end of the choice of a starting place", () => {
  test("gives a player who chose nothing a place in their country", async () => {
    const [ann, bob] = [human("ann"), human("bob")];
    const game = await lobby([ann, bob]);
    const home = game.ref(100, 100);
    game.addExecution(
      new SpawnTimerExecution("game_id", [{ player: ann.id, tile: home }]),
      new SpawnExecution("game_id", bob, game.ref(30, 30), true),
    );
    untilStart(game);

    const late = game.player(ann.id);
    expect(late.hasSpawned()).toBe(true);
    expect(late.isAlive()).toBe(true);
    expect(late.spawnTile()).toBe(home);
    // The one who chose stays where they asked.
    expect(game.player(bob.id).spawnTile()).toBe(game.ref(30, 30));
  });

  test("gives one without a country a free place", async () => {
    const ann = human("ann");
    const game = await lobby([ann]);
    game.addExecution(new SpawnTimerExecution("game_id"));
    untilStart(game);
    expect(game.player(ann.id).numTilesOwned()).toBeGreaterThan(0);
  });

  test("puts two friends of the same country side by side", async () => {
    const [ann, bob] = [human("ann"), human("bob")];
    const game = await lobby([ann, bob]);
    const home = game.ref(100, 100);
    game.addExecution(
      new SpawnTimerExecution("game_id", [
        { player: ann.id, tile: home },
        { player: bob.id, tile: home },
      ]),
    );
    untilStart(game);
    const [a, b] = [game.player(ann.id), game.player(bob.id)];
    expect(a.numTilesOwned()).toBe(b.numTilesOwned());
    expect(game.manhattanDist(a.spawnTile()!, b.spawnTile()!)).toBeLessThan(30);
  });

  test("a choice made on the last tick wins over the given place", async () => {
    const ann = human("ann");
    const game = await lobby([ann]);
    game.addExecution(
      new SpawnTimerExecution("game_id", [
        { player: ann.id, tile: game.ref(100, 100) },
      ]),
    );
    while (game.ticks() < game.config().numSpawnPhaseTurns()) {
      game.executeNextTick();
    }
    const chosen = game.ref(30, 30);
    game.addExecution(new SpawnExecution("game_id", ann, chosen, true));
    untilStart(game);
    expect(game.player(ann.id).spawnTile()).toBe(chosen);
    // Only the chosen place is theirs, not both.
    expect(game.owner(game.ref(100, 100)).isPlayer()).toBe(false);
  });

  test("the real start knows each player's country, also once restored", async () => {
    const start = scriptedGameStart({
      gameMap: GameMapType.World,
      gameMapSize: GameMapSize.Compact,
      bots: 0,
    });
    start.players = start.players
      .slice(0, 2)
      .map((p, i) => (i === 0 ? { ...p, nation: "fr" } : p));
    const runner = await createScriptedRunner("world", start);
    for (let t = 0; t < 40; t++) {
      runner.addTurn({ turnNumber: t, intents: [] });
      runner.executeNextTick();
    }
    const restored = await restoreScriptedRunner(
      "world",
      start,
      runner.snapshot(),
    );
    for (const r of [runner, restored]) {
      for (let t = 40; r.game.inSpawnPhase() && t < 400; t++) {
        r.addTurn({ turnNumber: t, intents: [] });
        r.executeNextTick();
      }
      expect(r.game.inSpawnPhase()).toBe(false);
    }
    const places = [runner, restored].map((r) =>
      r.game
        .allPlayers()
        .filter((p) => p.type() === PlayerType.Human)
        .map((p) => p.spawnTile()),
    );
    expect(places[0]).toHaveLength(2);
    expect(places[0]).not.toContain(undefined);
    expect(places[1]).toEqual(places[0]);
    expect((restored.game as GameImpl).hash()).toBe(
      (runner.game as GameImpl).hash(),
    );
  });
});
