import { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  Difficulty,
  PlayerInfo,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { WarshipExecution } from "@sovnation/engine/execution/WarshipExecution";
import { Game } from "@sovnation/engine/game/Game";
import { WaterPathFinder } from "@sovnation/engine/pathfinding/PathFinder";
import { beforeAll, describe, expect, test } from "vitest";
import { executeTicks } from "./util/utils";
import { setupSeasons, SUMMER } from "./util/Winter";

/**
 * SovNation: Djerba is drawn on water. Ships go round it, on the real Earth.
 */
let game: Game;
const at = (x: number, y: number): TileRef => game.ref(x, y);

beforeAll(async () => {
  game = await setupSeasons(
    [new PlayerInfo("me", PlayerType.Human, null, "me_id")],
    SUMMER,
    Difficulty.Medium,
    false,
    true,
  );
});

describe("Djerba", () => {
  test("is closed to ships, and only it", () => {
    expect(game.isWater(at(2050, 655))).toBe(true);
    for (const [x, y] of [
      [2050, 655],
      [2046, 652],
      [2050, 661],
      [2053, 657],
    ]) {
      expect(game.isDrawnIsle(at(x, y))).toBe(true);
      expect(game.isClosedWater(at(x, y))).toBe(true);
      expect(game.isSolidIce(at(x, y))).toBe(false);
      expect(game.isIcebound(at(x, y))).toBe(false);
    }
    expect(game.isClosedWater(at(2050, 645))).toBe(false);
  });

  test("no route goes over it", () => {
    const finder = new WaterPathFinder(game);
    const sea: TileRef[] = [];
    for (let y = 630; y < 690; y += 6) {
      for (let x = 2030; x < 2090; x += 6) {
        const tile = at(x, y);
        if (game.isWater(tile) && !game.isDrawnIsle(tile)) sea.push(tile);
      }
    }
    expect(sea.length).toBeGreaterThan(30);
    let routes = 0;
    for (const from of sea) {
      for (const to of [at(2120, 660), at(2060, 600), at(2086, 668)]) {
        const path = finder.findPath(from, to);
        if (path === null) continue;
        routes++;
        expect(path.filter((t) => game.isDrawnIsle(t))).toEqual([]);
      }
    }
    // The water behind it, to the west, is still reached.
    expect(routes).toBe(sea.length * 3);
  });

  test("a ship an older save left on it sails off", () => {
    const me = game.player("me_id");
    const ship = me.buildUnit(UnitType.Warship, at(2050, 655), {
      patrolTile: at(2120, 650),
    });
    game.addExecution(new WarshipExecution(ship));
    // It gathers way first.
    executeTicks(game, 40);
    expect(game.isDrawnIsle(ship.tile())).toBe(false);
    executeTicks(game, 60);
    expect(game.manhattanDist(ship.tile(), at(2120, 650))).toBeLessThan(40);
  });
});
