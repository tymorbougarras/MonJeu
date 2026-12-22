import { PlayerType, UnitType } from "@sovnation/engine-api/game/GameTypes";
import { EngineConfig } from "@sovnation/engine/configuration/EngineConfig";
import { Game, Player } from "@sovnation/engine/game/Game";
import { beforeAll, describe, expect, test } from "vitest";
import { BUILD_CATEGORIES } from "../../src/client/hud/BuildCategories";
import { playerInfo, setup } from "../util/Setup";

/** Needs the silo: the silo comes before them whatever it costs. */
const NEEDS_SILO = [UnitType.AtomBomb, UnitType.HydrogenBomb, UnitType.MIRV];

describe("the build menus go from the cheapest to the dearest", () => {
  let game: Game;
  let player: Player;

  beforeAll(async () => {
    game = await setup(
      "plains",
      {},
      [playerInfo("me", PlayerType.Human)],
      undefined,
      EngineConfig,
    );
    player = game.player("me");
  });

  const price = (type: UnitType) =>
    Number(game.unitInfo(type).cost(game, player));

  test.each(BUILD_CATEGORIES.map((c) => [c.key, c] as const))(
    "%s",
    (_key, category) => {
      const types = category.items
        .map((item) => item.type as UnitType)
        .filter((type) => type !== UnitType.MissileSilo);
      const prices = types.map(price);
      expect(prices).toEqual([...prices].sort((a, b) => a - b));
    },
  );

  test("the silo stands right before the first bomb that needs it", () => {
    const types = BUILD_CATEGORIES.flatMap((c) => c.items).map((i) => i.type);
    const first = Math.min(...NEEDS_SILO.map((t) => types.indexOf(t as never)));
    expect(types[first - 1]).toBe(UnitType.MissileSilo);
  });

  test("a menu has at most nine lines, one per digit", () => {
    for (const { items } of BUILD_CATEGORIES) {
      expect(items.length).toBeLessThanOrEqual(9);
    }
  });
});
