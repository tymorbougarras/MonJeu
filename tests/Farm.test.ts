import {
  PlayerInfo,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import {
  FARM_DECAY,
  FARM_MAX_BONUS,
} from "@sovnation/engine-lib/configuration/Config";
import { Game, Player } from "@sovnation/engine/game/Game";
import { setup } from "./util/Setup";

/** SovNation farms: faster troop regrowth, with diminishing returns. */
let game: Game;
let me: Player;

beforeEach(async () => {
  game = await setup("plains", { instantBuild: true, infiniteGold: true }, [
    new PlayerInfo("me", PlayerType.Human, null, "me_id"),
  ]);
  me = game.player("me_id");
  for (let x = 10; x < 40; x++) {
    for (let y = 10; y < 40; y++) me.conquer(game.ref(x, y));
  }
  me.addTroops(20_000);
});

test("a farm speeds up troop regrowth", () => {
  const before = game.config().troopIncreaseRate(me);
  me.buildUnit(UnitType.Farm, game.ref(20, 20), {});
  const after = game.config().troopIncreaseRate(me);
  expect(after / before).toBeCloseTo(1 + FARM_MAX_BONUS * (1 - FARM_DECAY), 5);
});

test("farm levels have diminishing returns", () => {
  const m = (levels: number) => {
    for (const f of me.units(UnitType.Farm)) f.delete(false);
    const farm = me.buildUnit(UnitType.Farm, game.ref(20, 20), {});
    for (let i = 1; i < levels; i++) farm.increaseLevel();
    return game.config().farmRegenMultiplier(me);
  };
  const one = m(1) - 1;
  const two = m(2) - 1;
  const ten = m(10) - 1;
  expect(two).toBeGreaterThan(one);
  expect(two).toBeLessThan(2 * one);
  expect(ten).toBeLessThan(FARM_MAX_BONUS);
});

test("farms can be built on plains", () => {
  expect(me.canBuild(UnitType.Farm, game.ref(25, 25))).not.toBe(false);
});
