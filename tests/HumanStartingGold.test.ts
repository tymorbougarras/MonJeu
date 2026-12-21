import {
  Difficulty,
  PlayerInfo,
  PlayerType,
} from "@sovnation/engine-api/game/GameTypes";
import { setup } from "./util/Setup";

/**
 * humanStartingGold is the opening treasury: the price of a first building.
 * On Easy it is the players' own, and the nations open with startingGold alone.
 */
describe("humanStartingGold", () => {
  const players = () => [
    new PlayerInfo("human", PlayerType.Human, null, "human"),
    new PlayerInfo("nation", PlayerType.Nation, null, "nation"),
  ];

  test("on Easy, goes to the human and not to the nation", async () => {
    const game = await setup(
      "big_plains",
      { difficulty: Difficulty.Easy, humanStartingGold: 125_000 },
      players(),
    );
    expect(game.player("human").gold()).toBe(125_000n);
    expect(game.player("nation").gold()).toBe(0n);
  });

  test("above Easy, goes to people and nations alike", async () => {
    const game = await setup(
      "big_plains",
      { difficulty: Difficulty.Medium, humanStartingGold: 125_000 },
      players(),
    );
    expect(game.player("human").gold()).toBe(125_000n);
    expect(game.player("nation").gold()).toBe(125_000n);
  });

  test("adds to the gold every country starts with", async () => {
    const game = await setup(
      "big_plains",
      {
        difficulty: Difficulty.Easy,
        startingGold: 50_000,
        humanStartingGold: 125_000,
      },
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
