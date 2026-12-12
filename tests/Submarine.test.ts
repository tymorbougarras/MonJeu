import {
  PlayerInfo,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { NukeExecution } from "@sovnation/engine/execution/NukeExecution";
import {
  SUBMARINE_RELOAD_TICKS,
  SUBMARINE_REVEAL_TICKS,
  SubmarineExecution,
} from "@sovnation/engine/execution/SubmarineExecution";
import { WarshipExecution } from "@sovnation/engine/execution/WarshipExecution";
import { Game, Player, Unit } from "@sovnation/engine/game/Game";
import { setup } from "./util/Setup";
import { executeTicks } from "./util/utils";

/**
 * The SovNation nuclear submarine on half_land_half_ocean (16×16, land on
 * x < 8): a mobile, stealthy silo with one atom bomb.
 */
let game: Game;
let me: Player;
let them: Player;

function own(p: Player, x0: number, x1: number, y0: number, y1: number) {
  for (let x = x0; x < x1; x++) {
    for (let y = y0; y < y1; y++) {
      if (game.isLand(game.ref(x, y))) p.conquer(game.ref(x, y));
    }
  }
}

function launchSub(): Unit {
  game.addExecution(
    new SubmarineExecution({ owner: me, patrolTile: game.ref(12, 8) }),
  );
  executeTicks(game, 2);
  const [sub] = me.units(UnitType.Submarine);
  expect(sub).toBeDefined();
  return sub;
}

describe("nuclear submarine", () => {
  beforeEach(async () => {
    game = await setup(
      "half_land_half_ocean",
      { infiniteGold: true, instantBuild: true },
      [
        new PlayerInfo("me", PlayerType.Human, null, "me_id"),
        new PlayerInfo("them", PlayerType.Human, null, "them_id"),
      ],
    );
    me = game.player("me_id");
    them = game.player("them_id");
    own(me, 0, 8, 0, 8);
    own(them, 0, 8, 8, 16);
    me.buildUnit(UnitType.Port, game.ref(7, 4), {});
    executeTicks(game, 50);
  });

  test("is built at a port, sails to its station and stays hidden", () => {
    const sub = launchSub();
    executeTicks(game, 40);
    expect(sub.tile()).toBe(game.ref(12, 8));
    // No enemy ship, port or airport anywhere: nobody can see it.
    expect(sub.isTargetable()).toBe(false);
  });

  test("an enemy port nearby reveals it", () => {
    const sub = launchSub();
    them.buildUnit(UnitType.Port, game.ref(7, 12), {});
    executeTicks(game, 10);
    expect(sub.isTargetable()).toBe(true);
  });

  test("fires one atom bomb without a silo, is revealed, then reloads", () => {
    const sub = launchSub();
    executeTicks(game, 10);
    expect(me.units(UnitType.MissileSilo)).toHaveLength(0);
    game.addExecution(
      new NukeExecution(UnitType.AtomBomb, me, game.ref(3, 12), null),
    );
    executeTicks(game, 3);
    expect(me.units(UnitType.AtomBomb)).toHaveLength(1);
    expect(sub.isInCooldown()).toBe(true);
    expect(sub.isTargetable()).toBe(true);
    // Only atom bombs: no hydrogen bomb from a submarine.
    expect(me.canBuild(UnitType.HydrogenBomb, game.ref(3, 12))).toBe(false);
    executeTicks(game, SUBMARINE_REVEAL_TICKS + 10);
    expect(sub.isTargetable()).toBe(false);
    executeTicks(game, SUBMARINE_RELOAD_TICKS);
    expect(sub.isInCooldown()).toBe(false);
  });

  test("warships ignore a hidden submarine and shoot a revealed one", () => {
    const sub = me.buildUnit(UnitType.Submarine, game.ref(12, 8), {
      patrolTile: game.ref(12, 8),
    });
    sub.setTargetable(false);
    const warship = them.buildUnit(UnitType.Warship, game.ref(12, 12), {
      patrolTile: game.ref(12, 12),
    });
    game.addExecution(new WarshipExecution(warship));
    executeTicks(game, 20);
    expect(warship.targetUnit()).toBeUndefined();
    expect(sub.health()).toBe(
      game.config().unitInfo(UnitType.Submarine).maxHealth,
    );
    sub.setTargetable(true);
    executeTicks(game, 20);
    expect(warship.targetUnit()).toBe(sub);
  });
});
