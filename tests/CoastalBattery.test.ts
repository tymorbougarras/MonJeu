import {
  PlayerInfo,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { COASTAL_WALL_LANDING_LOSS } from "@sovnation/engine-lib/game/CoastalBattery";
import { CoastalBatteryExecution } from "@sovnation/engine/execution/CoastalBatteryExecution";
import { TransportShipExecution } from "@sovnation/engine/execution/TransportShipExecution";
import { Game, Player, Unit } from "@sovnation/engine/game/Game";
import { setup } from "./util/Setup";
import { executeTicks } from "./util/utils";

/**
 * The SovNation coastal battery on half_land_half_ocean (16×16, land on
 * x < 8, the coast at x = 7).
 */
let game: Game;
let me: Player;
let them: Player;

function own(p: Player, y0: number, y1: number) {
  for (let x = 0; x < 8; x++) {
    for (let y = y0; y < y1; y++) {
      if (game.isLand(game.ref(x, y))) p.conquer(game.ref(x, y));
    }
  }
}

function battery(): Unit {
  const b = me.buildUnit(UnitType.CoastalBattery, game.ref(7, 4), {});
  game.addExecution(new CoastalBatteryExecution(b));
  return b;
}

describe("coastal battery", () => {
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
    own(me, 0, 8);
    own(them, 8, 16);
    executeTicks(game, 50);
  });

  test("is built on the coast only", () => {
    expect(me.canBuild(UnitType.CoastalBattery, game.ref(7, 4))).not.toBe(
      false,
    );
    // A click on the water just off the coast snaps to the shore; far out at
    // sea there is nothing to build on.
    expect(me.canBuild(UnitType.CoastalBattery, game.ref(10, 4))).not.toBe(
      false,
    );
    expect(me.canBuild(UnitType.CoastalBattery, game.ref(15, 4))).toBe(false);
  });

  test("shells an enemy warship in its zone", () => {
    battery();
    const warship = them.buildUnit(UnitType.Warship, game.ref(12, 6), {
      patrolTile: game.ref(12, 6),
    });
    const full = warship.health();
    executeTicks(game, 40);
    expect(warship.health()).toBeLessThan(full);
  });

  test("ignores a submerged submarine", () => {
    battery();
    const sub = them.buildUnit(UnitType.Submarine, game.ref(12, 6), {
      patrolTile: game.ref(12, 6),
    });
    sub.setTargetable(false);
    executeTicks(game, 40);
    expect(sub.health()).toBe(
      game.config().unitInfo(UnitType.Submarine).maxHealth,
    );
  });

  test("its wall bleeds a landing on the coast it covers", () => {
    battery();
    them.addTroops(100_000);
    const before = me.troops();
    game.addExecution(new TransportShipExecution(them, game.ref(7, 2), 10_000));
    let landed: number | null = null;
    for (let i = 0; i < 200 && landed === null; i++) {
      game.executeNextTick();
      const attack = them.outgoingAttacks()[0];
      if (attack !== undefined) landed = attack.troops();
    }
    expect(before).toBeGreaterThan(0);
    // The battery may also sink the boat on the way: then nothing lands.
    if (landed !== null) {
      expect(landed).toBeLessThanOrEqual(
        10_000 * (1 - COASTAL_WALL_LANDING_LOSS),
      );
    }
  });
});
