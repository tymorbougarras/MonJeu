import {
  GameMapType,
  PlayerInfo,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { MoveWarshipExecution } from "@sovnation/engine/execution/MoveWarshipExecution";
import { expect, test, vi } from "vitest";
import { setup } from "./util/Setup";

/** SovNation: ships ordered to a sea they can't reach say so. */
test("ships sent to a closed sea stay, and their owner is told", async () => {
  const game = await setup(
    "../../../resources/maps/world4000",
    {
      gameMap: GameMapType.World4000,
      instantBuild: true,
      disableNavMesh: false,
    },
    [new PlayerInfo("me", PlayerType.Human, null, "me_id")],
  );
  const me = game.player("me_id");
  const atlantic = game.ref(1500, 800);
  expect(game.isOcean(atlantic)).toBe(true);
  // The Aral Sea: water, but no way there from the ocean.
  const lake = game.ref(2590, 530);
  expect(game.isWater(lake)).toBe(true);
  const ship = me.buildUnit(UnitType.Warship, atlantic, {
    patrolTile: atlantic,
  });
  const said = vi.spyOn(game, "displayMessage");
  const order = (to: number) =>
    new MoveWarshipExecution(me, [ship.id()], to).init(game, game.ticks());
  order(lake);
  expect(ship.warshipState().patrolTile).toBe(atlantic);
  expect(said.mock.calls.map(([message]) => message)).toEqual([
    "events_display.ships_no_way",
  ]);
  order(game.ref(1510, 800));
  expect(ship.warshipState().patrolTile).toBe(game.ref(1510, 800));
  expect(said).toHaveBeenCalledTimes(1);
});
