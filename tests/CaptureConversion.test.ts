import {
  PlayerInfo,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { PlayerExecution } from "@sovnation/engine/execution/PlayerExecution";
import { Game, Player } from "@sovnation/engine/game/Game";
import { captureConversionTicks } from "@sovnation/engine/game/UnitImpl";
import { setup } from "./util/Setup";
import { executeTicks } from "./util/utils";

/** SovNation: a captured structure serves its new owner only once converted. */
let game: Game;
let a: Player;
let b: Player;

beforeEach(async () => {
  game = await setup("plains", { instantBuild: true }, [
    new PlayerInfo("a", PlayerType.Human, null, "a_id"),
    new PlayerInfo("b", PlayerType.Human, null, "b_id"),
  ]);
  a = game.player("a_id");
  b = game.player("b_id");
  for (let x = 10; x < 30; x++) {
    for (let y = 10; y < 30; y++) a.conquer(game.ref(x, y));
  }
  b.conquer(game.ref(40, 40));
  game.addExecution(new PlayerExecution(a), new PlayerExecution(b));
  executeTicks(game, 2);
});

test("a captured city converts before adding to the captor's troop cap", () => {
  const city = a.buildUnit(UnitType.City, game.ref(20, 20), {});
  const capBefore = game.config().maxTroops(b);
  b.conquer(game.ref(20, 20));
  executeTicks(game, 1); // structures change hands on their owner's tick
  expect(city.owner()).toBe(b);
  expect(city.isConverting()).toBe(true);
  expect(city.isUnderConstruction()).toBe(true);
  // The city's bonus has not reached its new owner yet.
  expect(game.config().maxTroops(b)).toBeLessThan(
    capBefore + game.config().cityTroopIncrease(),
  );
  executeTicks(game, captureConversionTicks(city.level()) + 1);
  expect(city.isConverting()).toBe(false);
  expect(city.isUnderConstruction()).toBe(false);
  expect(game.config().maxTroops(b)).toBeGreaterThanOrEqual(
    capBefore + game.config().cityTroopIncrease(),
  );
});

test("retaking a converting structure puts it straight back in service", () => {
  const port = a.buildUnit(UnitType.City, game.ref(15, 15), {});
  b.conquer(game.ref(15, 15));
  executeTicks(game, 10);
  expect(port.owner()).toBe(b);
  expect(port.isConverting()).toBe(true);
  a.conquer(game.ref(15, 15));
  executeTicks(game, 1);
  expect(port.owner()).toBe(a);
  expect(port.isConverting()).toBe(false);
});

test("a freshly built structure does not convert", () => {
  const city = a.buildUnit(UnitType.City, game.ref(12, 12), {});
  expect(city.isConverting()).toBe(false);
});
