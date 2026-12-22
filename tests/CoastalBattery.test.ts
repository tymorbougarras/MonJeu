import {
  PlayerInfo,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { GameUpdateType } from "@sovnation/engine-api/game/GameUpdates";
import { renderTroops } from "@sovnation/engine-lib/Format";
import {
  COASTAL_BATTERY_BOAT_LOSS,
  COASTAL_BATTERY_DAMAGE,
  COASTAL_BATTERY_RELOAD_TICKS,
  COASTAL_STRIP_WIDTH,
  COASTAL_WALL_LANDING_LOSS,
} from "@sovnation/engine-lib/game/CoastalBattery";
import { CoastalBatteryExecution } from "@sovnation/engine/execution/CoastalBatteryExecution";
import { TransportShipExecution } from "@sovnation/engine/execution/TransportShipExecution";
import { Game, Player, Unit } from "@sovnation/engine/game/Game";
import { setup } from "./util/Setup";
import { roundTrip } from "./util/Snapshot";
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

function battery(y = 4): Unit {
  const b = me.buildUnit(UnitType.CoastalBattery, game.ref(7, y), {});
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

  /** A ship of theirs lying off my coast, `off` tiles from the shore. */
  const shipOff = (off: number, type: UnitType = UnitType.Warship) =>
    them.buildUnit(type as UnitType.Warship, game.ref(7 + off, 4), {
      patrolTile: game.ref(7 + off, 4),
    });

  test("shells what comes close to its coast, and nothing further out", () => {
    battery();
    const close = shipOff(COASTAL_STRIP_WIDTH);
    const clear = shipOff(COASTAL_STRIP_WIDTH + 1);
    const carrier = shipOff(COASTAL_STRIP_WIDTH + 2, UnitType.AircraftCarrier);
    const hull = carrier.health();
    executeTicks(game, 60);
    expect(close.health()).toBeLessThan(close.maxHealth());
    expect(clear.health()).toBe(clear.maxHealth());
    expect(carrier.health()).toBe(hull);
  });

  test("a whole line of batteries hits a ship no harder than one", () => {
    for (const y of [2, 3, 4, 5, 6]) battery(y);
    const ship = shipOff(2);
    const reloads = 3;
    executeTicks(game, reloads * COASTAL_BATTERY_RELOAD_TICKS);
    const hits = (ship.maxHealth() - ship.health()) / COASTAL_BATTERY_DAMAGE;
    expect(hits).toBe(reloads);
    // It has had the time to feel it and leave.
    expect(ship.isActive()).toBe(true);
  });

  test("nor do batteries that fire out of step", () => {
    battery(3);
    const ship = shipOff(2);
    executeTicks(game, 10);
    battery(4);
    executeTicks(game, 8);
    battery(5);
    executeTicks(game, 2 * COASTAL_BATTERY_RELOAD_TICKS);
    const hits = (ship.maxHealth() - ship.health()) / COASTAL_BATTERY_DAMAGE;
    expect(hits).toBeGreaterThanOrEqual(2);
    expect(hits).toBeLessThanOrEqual(3);
  });

  test("shares its shells out among a fleet", () => {
    battery();
    const fleet = [2, 3, 4].map((off) => shipOff(off));
    executeTicks(game, 3 * COASTAL_BATTERY_RELOAD_TICKS);
    for (const ship of fleet) {
      expect(ship.maxHealth() - ship.health()).toBe(COASTAL_BATTERY_DAMAGE);
    }
  });

  test("a boat in front is no shield where there is more than one gun", () => {
    battery(3);
    battery(5);
    them.buildUnit(UnitType.TransportShip, game.ref(9, 4), { troops: 1000 });
    const ship = shipOff(4);
    executeTicks(game, 2 * COASTAL_BATTERY_RELOAD_TICKS);
    expect(ship.health()).toBeLessThan(ship.maxHealth());
  });

  test("a game saved between two shells shells on at the same pace", async () => {
    for (const y of [3, 5]) battery(y);
    const ship = shipOff(2);
    executeTicks(game, 30);
    const { restored } = await roundTrip(game, "half_land_half_ocean");
    const twin = restored
      .player("them_id")
      .units(UnitType.Warship)
      .find((u) => u.id() === ship.id())!;
    for (let i = 0; i < 60; i++) {
      game.executeNextTick();
      restored.executeNextTick();
      expect(twin.health()).toBe(ship.health());
    }
    expect(ship.health()).toBeLessThan(ship.maxHealth());
  });

  test("spares its friends, and every merchant", () => {
    battery();
    const ship = shipOff(2);
    const port = them.buildUnit(UnitType.Port, game.ref(7, 10), {});
    const merchant = them.buildUnit(UnitType.TradeShip, game.ref(9, 4), {
      targetUnit: port,
      lastSetSafeFromPirates: 0,
    });
    them.createAllianceRequest(me)?.accept();
    expect(me.isAlliedWith(them)).toBe(true);
    executeTicks(game, 60);
    expect(ship.health()).toBe(ship.maxHealth());
    me.breakAlliance(me.allianceWith(them)!);
    executeTicks(game, 60);
    expect(ship.health()).toBeLessThan(ship.maxHealth());
    expect(merchant.isActive()).toBe(true);
  });

  test("of two ships just come in, the boat first", () => {
    battery();
    const ship = shipOff(1);
    const boat = them.buildUnit(UnitType.TransportShip, game.ref(11, 4), {
      troops: 1000,
    });
    executeTicks(game, COASTAL_BATTERY_RELOAD_TICKS - 1);
    expect(boat.troops()).toBeLessThan(1000);
    expect(ship.health()).toBe(ship.maxHealth());
  });

  test("ignores a submerged submarine", () => {
    battery();
    const sub = shipOff(3, UnitType.Submarine);
    sub.setTargetable(false);
    executeTicks(game, 40);
    expect(sub.health()).toBe(
      game.config().unitInfo(UnitType.Submarine).maxHealth,
    );
  });

  test("a boat it hits bleeds and sails on, down to its last men", () => {
    battery();
    const boat = them.buildUnit(UnitType.TransportShip, game.ref(10, 4), {
      troops: 1000,
    });
    let told = 0;
    let shells = 0;
    let before = boat.troops();
    for (let i = 0; i < 4 * COASTAL_BATTERY_RELOAD_TICKS; i++) {
      const updates = game.executeNextTick();
      const news = (updates[GameUpdateType.DisplayEvent] ?? []).filter(
        (e) => e.message === "events_display.boat_shelled",
      );
      told += news.length;
      for (const { params } of news) {
        expect(params?.troops).toBe(renderTroops(before - boat.troops()));
      }
      if (boat.troops() === before) continue;
      shells++;
      expect(boat.troops()).toBe(
        Math.floor(before * (1 - COASTAL_BATTERY_BOAT_LOSS)),
      );
      before = boat.troops();
    }
    expect(shells).toBeGreaterThanOrEqual(3);
    expect(told).toBe(shells);
    expect(boat.isActive()).toBe(true);
    // One man left has no crew to lose.
    boat.setTroops(1);
    executeTicks(game, 2 * COASTAL_BATTERY_RELOAD_TICKS);
    expect(boat.isActive()).toBe(false);
  });

  test("its wall bleeds a landing on the coast it covers", () => {
    battery();
    them.addTroops(100_000);
    game.addExecution(new TransportShipExecution(them, game.ref(7, 2), 10_000));
    let landed: number | null = null;
    for (let i = 0; i < 200 && landed === null; i++) {
      game.executeNextTick();
      const attack = them.outgoingAttacks()[0];
      if (attack !== undefined) landed = attack.troops();
    }
    // Dear, but not hopeless: what the wall leaves gets ashore.
    expect(landed).not.toBeNull();
    expect(landed!).toBeLessThanOrEqual(
      10_000 * (1 - COASTAL_WALL_LANDING_LOSS),
    );
    expect(landed!).toBeGreaterThan(1000);
  });
});
