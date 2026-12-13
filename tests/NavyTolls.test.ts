import { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  PlayerInfo,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { coastalBatteryRange } from "@sovnation/engine-lib/game/CoastalBattery";
import { WarshipExecution } from "@sovnation/engine/execution/WarshipExecution";
import { Game, Player, Unit } from "@sovnation/engine/game/Game";
import { setup } from "./util/Setup";

/**
 * SovNation coastal tolls: an AI's warship on patrol skirts a foreign
 * battery's zone when the detour is short; a player's warship sails where
 * it is sent. Off Portugal on the test world map (see CoastalToll.test.ts).
 */
let game: Game;
let owner: Player;
let ai: Player;
let human: Player;

function inZone(battery: Unit, tile: TileRef): boolean {
  const r = coastalBatteryRange(battery.level());
  return game.euclideanDistSquared(battery.tile(), tile) <= r * r;
}

/** Tiles a warship crosses on patrol from (850, 240) to (850, 300). */
function patrolCourse(p: Player): TileRef[] {
  const start = game.ref(850, 240);
  const goal = game.ref(850, 300);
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
  let battery: Unit;

  beforeEach(async () => {
    game = await setup("world", { instantBuild: true }, [
      new PlayerInfo("owner", PlayerType.Human, null, "owner_id"),
      new PlayerInfo("human", PlayerType.Human, null, "human_id"),
    ]);
    game.addPlayer(new PlayerInfo("ai", PlayerType.Nation, null, "ai_id"));
    owner = game.player("owner_id");
    human = game.player("human_id");
    ai = game.player("ai_id");
    const tile = game.ref(884, 270);
    owner.conquer(tile);
    battery = owner.buildUnit(UnitType.CoastalBattery, tile, {});
    game.executeNextTick();
  });

  test("an AI warship on patrol skirts a foreign battery's zone", () => {
    const course = patrolCourse(ai);
    expect(course.some((t) => inZone(battery, t))).toBe(false);
  });

  test("a player's warship sails straight through it", () => {
    const course = patrolCourse(human);
    expect(course.some((t) => inZone(battery, t))).toBe(true);
  });
});
