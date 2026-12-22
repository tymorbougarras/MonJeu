import { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  PlayerInfo,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { CoastalBatteryExecution } from "@sovnation/engine/execution/CoastalBatteryExecution";
import { MoveWarshipExecution } from "@sovnation/engine/execution/MoveWarshipExecution";
import { WarshipExecution } from "@sovnation/engine/execution/WarshipExecution";
import { inTollZone, tollZones } from "@sovnation/engine/game/CoastalToll";
import { Game, Player } from "@sovnation/engine/game/Game";
import { holdCoast } from "./util/Coast";
import { setup } from "./util/Setup";

/**
 * SovNation coastal batteries: every warship on a routine course, a player's
 * included, skirts the strip under a foreign battery's guns when the detour
 * is short. Down the coast of Portugal on the test world map (see
 * CoastalToll.test.ts).
 */
let game: Game;
let owner: Player;
let ai: Player;
let human: Player;

function inZone(tile: TileRef): boolean {
  return tollZones(game).some((z) => inTollZone(z, game.x(tile), game.y(tile)));
}

/** Tiles a warship crosses on patrol from (878, 225) to (879, 296). */
function patrolCourse(p: Player): TileRef[] {
  const start = game.ref(878, 225);
  const goal = game.ref(879, 296);
  const ship = p.buildUnit(UnitType.Warship, start, { patrolTile: start });
  game.addExecution(new WarshipExecution(ship));
  game.executeNextTick();
  ship.setTargetTile(goal);
  const course: TileRef[] = [ship.tile()];
  for (let i = 0; i < 200 && game.manhattanDist(ship.tile(), goal) > 1; i++) {
    ship.setTargetTile(goal);
    game.executeNextTick();
    course.push(ship.tile());
  }
  expect(game.manhattanDist(ship.tile(), goal)).toBeLessThanOrEqual(1);
  ship.delete(false);
  return course;
}

describe("warships and coastal tolls", () => {
  beforeEach(async () => {
    game = await setup("world", { instantBuild: true }, [
      new PlayerInfo("owner", PlayerType.Human, null, "owner_id"),
      new PlayerInfo("human", PlayerType.Human, null, "human_id"),
    ]);
    game.addPlayer(new PlayerInfo("ai", PlayerType.Nation, null, "ai_id"));
    owner = game.player("owner_id");
    human = game.player("human_id");
    ai = game.player("ai_id");
    const tile = game.ref(882, 270);
    holdCoast(game, owner, tile);
    owner.buildUnit(UnitType.CoastalBattery, tile, {});
    game.executeNextTick();
  });

  test("its owner's warship sails close along that coast", () => {
    expect(patrolCourse(owner).some(inZone)).toBe(true);
  });

  test("an AI's warship on patrol keeps off it", () => {
    expect(patrolCourse(ai).some(inZone)).toBe(false);
  });

  test("and so does a player's", () => {
    expect(patrolCourse(human).some(inZone)).toBe(false);
  });

  test.each([
    ["sent through", true],
    ["on the wrong side of its station", false],
  ])(
    "a strait lined with guns costs a warship dear, but lets it through: %s",
    (_, sent) => {
      // Gibraltar, a battery on each shore.
      for (const [x, y] of [
        [901, 290],
        [903, 293],
      ]) {
        const gun = game.ref(x, y);
        expect(game.isLand(gun)).toBe(true);
        holdCoast(game, owner, gun);
        const battery = owner.buildUnit(UnitType.CoastalBattery, gun, {});
        game.addExecution(new CoastalBatteryExecution(battery));
      }
      const start = game.ref(860, 291);
      const goal = game.ref(940, 289);
      const ship = human.buildUnit(UnitType.Warship, start, {
        patrolTile: sent ? start : goal,
      });
      game.addExecution(new WarshipExecution(ship));
      game.executeNextTick();
      game.executeNextTick();
      if (sent) {
        game.addExecution(new MoveWarshipExecution(human, [ship.id()], goal));
      } else {
        ship.setTargetTile(undefined);
      }
      for (
        let i = 0;
        i < 300 && game.manhattanDist(ship.tile(), goal) > 4;
        i++
      ) {
        game.executeNextTick();
      }
      expect(game.manhattanDist(ship.tile(), goal)).toBeLessThanOrEqual(4);
      expect(ship.health()).toBeLessThan(ship.maxHealth());
      expect(ship.health()).toBeGreaterThan(0);
    },
  );
});
