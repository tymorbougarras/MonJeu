import type { CheatRules } from "@sovnation/engine-api/Cheats";
import { PlayerInfo, PlayerType } from "@sovnation/engine-api/game/GameTypes";
import { isIce } from "@sovnation/engine-lib/game/Seasons";
import { CheatOrderExecution } from "@sovnation/engine/execution/cheat/CheatOrderExecution";
import type { Game } from "@sovnation/engine/game/Game";
import { setupSeasons, tileNear } from "./util/Winter";

/** SovNation: the test panel moves the calendar, on the real Earth. */
describe("the season chosen in the test panel", () => {
  let game: Game;

  const turn = (rules: CheatRules) => {
    game.addExecution(
      new CheatOrderExecution(
        game.player("me_id"),
        { do: "rules", rules },
        "seasongame",
      ),
    );
    game.executeNextTick();
    game.executeNextTick();
  };

  it("freezes the seas at once, and thaws them again", async () => {
    game = await setupSeasons([
      new PlayerInfo("me", PlayerType.Human, null, "me_id"),
    ]);
    const helsinki = tileNear(
      game,
      25,
      59.9,
      (t) => game.isWater(t) && game.magnitude(t) >= 2,
    );
    expect(game.isClosedWater(helsinki)).toBe(false);
    turn({ seasonShift: 5_800 });
    expect(game.isClosedWater(helsinki)).toBe(true);
    const season = game.config().seasonAt(game.ticks() - 1)!;
    let wrong = 0;
    for (let t = 0; t < game.width() * game.height(); t++) {
      if (game.isClosedWater(t) !== isIce(game.map(), t, season)) wrong++;
    }
    expect(wrong).toBe(0);
    turn({});
    expect(game.isClosedWater(helsinki)).toBe(false);
  });
});
