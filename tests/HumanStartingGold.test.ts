import { PlayerInfo, PlayerType } from "@sovnation/engine-api/game/GameTypes";
import { setup } from "./util/Setup";

/**
 * humanStartingGold is the players' own opening treasury: the nations open
 * with startingGold alone.
 */
describe("humanStartingGold", () => {
  const players = () => [
    new PlayerInfo("human", PlayerType.Human, null, "human"),
    new PlayerInfo("nation", PlayerType.Nation, null, "nation"),
  ];

  test("goes to the human and not to the nation", async () => {
    const game = await setup(
      "big_plains",
      { humanStartingGold: 125_000 },
      players(),
    );
    expect(game.player("human").gold()).toBe(125_000n);
    expect(game.player("nation").gold()).toBe(0n);
  });

  test("adds to the gold every country starts with", async () => {
    const game = await setup(
      "big_plains",
      { startingGold: 50_000, humanStartingGold: 125_000 },
      players(),
    );
    expect(game.player("human").gold()).toBe(175_000n);
    expect(game.player("nation").gold()).toBe(50_000n);
  });

  test("is nothing when the game does not set it", async () => {
    const game = await setup("big_plains", {}, players());
    expect(game.player("human").gold()).toBe(0n);
  });
});
