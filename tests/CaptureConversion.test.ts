import {
  PlayerInfo,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import {
  captureConversionTicks,
  STRIKE_KNOCKOUT_TICKS,
} from "@sovnation/engine-lib/game/StrikeRules";
import { PlayerExecution } from "@sovnation/engine/execution/PlayerExecution";
import { isSheltered } from "@sovnation/engine/execution/strike/Strike";
import { Game, Player } from "@sovnation/engine/game/Game";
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

test("a captured structure stopped by a hit much later is no capture again", () => {
  const city = a.buildUnit(UnitType.City, game.ref(15, 15), {});
  b.conquer(game.ref(15, 15));
  executeTicks(game, captureConversionTicks(city.level()) + 2);
  expect(city.toUpdate().lastOwnerID).toBe(a.smallID());
  city.knockOut(300);
  // Drawn in its owner's colours, as any building out of service.
  expect(city.toUpdate().lastOwnerID).toBeUndefined();
  a.conquer(game.ref(15, 15));
  executeTicks(game, 1);
  // Its first owner takes it back as anyone would.
  expect(city.owner()).toBe(a);
  expect(city.isConverting()).toBe(true);
  expect(city.toUpdate().lastOwnerID).toBe(b.smallID());
});

test("a hit during the conversion doesn't hide the capture", () => {
  const city = a.buildUnit(UnitType.City, game.ref(15, 15), {});
  b.conquer(game.ref(15, 15));
  executeTicks(game, 2);
  city.knockOut(10_000);
  expect(city.toUpdate().lastOwnerID).toBe(a.smallID());
});

test("only a strike shelters a building from the next one", () => {
  const taken = a.buildUnit(UnitType.City, game.ref(15, 15), {});
  const struck = a.buildUnit(UnitType.City, game.ref(12, 12), {});
  const both = a.buildUnit(UnitType.City, game.ref(16, 15), {});
  b.conquer(taken.tile());
  b.conquer(both.tile());
  struck.knockOut(STRIKE_KNOCKOUT_TICKS);
  executeTicks(game, 20);
  both.knockOut(STRIKE_KNOCKOUT_TICKS);
  executeTicks(game, STRIKE_KNOCKOUT_TICKS + 5);
  expect([taken, struck, both].map((u) => u.isConverting())).toEqual([
    false,
    false,
    false,
  ]);
  expect(isSheltered(game, taken)).toBe(false);
  expect(isSheltered(game, struck)).toBe(true);
  expect(isSheltered(game, both)).toBe(true);
});
