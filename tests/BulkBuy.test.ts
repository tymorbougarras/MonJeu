import {
  PlayerInfo,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { ConstructionExecution } from "@sovnation/engine/execution/ConstructionExecution";
import { Game, Player } from "@sovnation/engine/game/Game";
import { setup } from "./util/Setup";
import { executeTicks } from "./util/utils";

/** SovNation bulk buying: one order, several units or levels. */
let game: Game;
let me: Player;

describe("bulk buying", () => {
  beforeEach(async () => {
    game = await setup("half_land_half_ocean", { instantBuild: true }, [
      new PlayerInfo("me", PlayerType.Human, null, "me_id"),
    ]);
    me = game.player("me_id");
    for (let x = 0; x < 8; x++) {
      for (let y = 0; y < 16; y++) me.conquer(game.ref(x, y));
    }
    me.buildUnit(UnitType.Port, game.ref(7, 8), {});
    executeTicks(game, 50);
  });

  test("cities bought ×3 are three cities, side by side", () => {
    // The test map is too small for structures 6 tiles apart.
    vi.spyOn(game.config(), "structureMinDist").mockReturnValue(3);
    me.addGold(100_000_000n);
    game.addExecution(
      new ConstructionExecution(me, UnitType.City, game.ref(2, 2), false, 3),
    );
    executeTicks(game, 5);
    const cities = me.units(UnitType.City);
    expect(cities).toHaveLength(3);
    expect(new Set(cities.map((c) => c.tile())).size).toBe(3);
    for (const c of cities) expect(c.level()).toBe(1);
  });

  test("a structure order stops when the gold runs out", () => {
    vi.spyOn(game.config(), "structureMinDist").mockReturnValue(3);
    const one = game.unitInfo(UnitType.City).cost(game, me);
    me.addGold(one - me.gold() + one / 2n);
    game.addExecution(
      new ConstructionExecution(me, UnitType.City, game.ref(2, 2), false, 3),
    );
    executeTicks(game, 5);
    expect(me.units(UnitType.City)).toHaveLength(1);
  });

  test("warships bought ×3 launch three ships", () => {
    me.addGold(100_000_000n);
    game.addExecution(
      new ConstructionExecution(
        me,
        UnitType.Warship,
        game.ref(12, 8),
        false,
        3,
      ),
    );
    executeTicks(game, 5);
    expect(me.units(UnitType.Warship)).toHaveLength(3);
  });

  test("a bulk order stops when the gold runs out", () => {
    const one = game.unitInfo(UnitType.Warship).cost(game, me);
    me.addGold(one - me.gold() + one / 2n);
    game.addExecution(
      new ConstructionExecution(
        me,
        UnitType.Warship,
        game.ref(12, 8),
        false,
        3,
      ),
    );
    executeTicks(game, 5);
    expect(me.units(UnitType.Warship)).toHaveLength(1);
  });
});
