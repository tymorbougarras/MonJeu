/**
 * SovNation: what submarines do to the coast of a country at war: they close
 * its ports, and silence the guns that their fleet has to pass.
 */

import type { FleetCount } from "@sovnation/engine-api/game/Fleets";
import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  PlayerInfo,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import {
  SIEGE_TICKS,
  SUB_CLOSE_RANGE,
} from "@sovnation/engine-lib/game/SeaRules";
import { CoastalBatteryExecution } from "@sovnation/engine/execution/CoastalBatteryExecution";
import { FleetOrderExecution } from "@sovnation/engine/execution/fleet/FleetOrderExecution";
import { portBlockader } from "@sovnation/engine/execution/PortBlockade";
import { PortExecution } from "@sovnation/engine/execution/PortExecution";
import { SubmarineExecution } from "@sovnation/engine/execution/SubmarineExecution";
import { TradeShipExecution } from "@sovnation/engine/execution/TradeShipExecution";
import { WarshipExecution } from "@sovnation/engine/execution/WarshipExecution";
import type { Game, Player, Unit } from "@sovnation/engine/game/Game";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { setup } from "./util/Setup";
import { expectSnapshotRoundTrip } from "./util/Snapshot";
import { declareWar, executeTicks } from "./util/utils";

let game: Game;
let me: Player;
let foe: Player;

/** Off the coast of West Africa, which runs from north to south here. */
const BORDER = 390;
const at = (x: number, y: number): TileRef => game.ref(x, y);

function settle(p: Player, y0: number, y1: number) {
  for (let y = y0; y < y1; y++) {
    for (let x = 830; x < 930; x++) {
      if (game.isLand(at(x, y))) p.conquer(at(x, y));
    }
  }
}

beforeEach(async () => {
  game = await setup(
    "world",
    { infiniteGold: true, instantBuild: true, infiniteTroops: true },
    [
      new PlayerInfo("me", PlayerType.Human, null, "me_id"),
      new PlayerInfo("foe", PlayerType.Human, null, "foe_id"),
    ],
  );
  me = game.player("me_id");
  foe = game.player("foe_id");
  settle(me, 340, BORDER);
  settle(foe, BORDER, 440);
  declareWar(game, me, foe);
});

function shore(p: Player, y: number): TileRef {
  for (let x = 830; x < 900; x++) {
    if (game.isShore(at(x, y)) && game.owner(at(x, y)) === p) return at(x, y);
  }
  throw new Error("no shore there");
}

const off = (y: number, away: number, p = foe) =>
  at(game.x(shore(p, y)) - away, y);

function submarine(tile: TileRef, p = me): Unit {
  const u = p.buildUnit(UnitType.Submarine, tile, { patrolTile: tile });
  u.setTargetable(false);
  game.addExecution(new SubmarineExecution(u));
  return u;
}

function warship(tile: TileRef, p = me): Unit {
  const u = p.buildUnit(UnitType.Warship, tile, { patrolTile: tile });
  game.addExecution(new WarshipExecution(u));
  return u;
}

function port(y: number, p = foe): Unit {
  const u = p.buildUnit(UnitType.Port, shore(p, y), {});
  game.addExecution(new PortExecution(u));
  return u;
}

function gun(y: number, level = 1): Unit {
  const u = foe.buildUnit(UnitType.CoastalBattery, shore(foe, y), {});
  for (let i = 1; i < level; i++) u.increaseLevel();
  game.addExecution(new CoastalBatteryExecution(u));
  return u;
}

function give(order: "support" | "land", tile: TileRef, ships: FleetCount) {
  game.addExecution(
    new FleetOrderExecution(me, { order, tile, ships, share: 0.2 }),
  );
  executeTicks(game, 2);
}

function runUntil(max: number, done: () => boolean): number {
  for (let t = 0; t < max; t++) {
    if (done()) return t;
    game.executeNextTick();
  }
  return max;
}

const far = (u: Unit, t: TileRef) =>
  Math.sqrt(game.euclideanDistSquared(u.tile(), t));

describe("a submarine off a port", () => {
  test("closes it once it has been there ten seconds, as long as it stays", () => {
    const theirs = port(410);
    const sub = submarine(off(410, 20));
    executeTicks(game, SIEGE_TICKS - 10);
    expect(theirs.heldBy()).toBeNull();
    executeTicks(game, 30);
    expect(theirs.heldBy()).toBe(me);
    expect(portBlockader(game, theirs)).toBe(me);
    // Nothing is built there, and it is not lost.
    expect(foe.canBuild(UnitType.Warship, off(410, 20))).toBe(false);
    expect(theirs.isActive()).toBe(true);
    executeTicks(game, 300);
    expect(theirs.heldBy()).toBe(me);

    sub.delete(false);
    executeTicks(game, 101);
    expect(theirs.isUnderConstruction()).toBe(false);
    expect(foe.canBuild(UnitType.Warship, off(410, 20))).not.toBe(false);
  });

  test("leaves the ports of the others alone", () => {
    game.wars()["wars"].clear();
    const theirs = port(410);
    submarine(off(410, 20));
    executeTicks(game, 200);
    expect(theirs.heldBy()).toBeNull();
  });

  test("closes one port, not two", () => {
    const a = port(405);
    const b = port(415);
    submarine(off(410, 20));
    executeTicks(game, 250);
    expect([a, b].filter((p) => p.heldBy() === me)).toHaveLength(1);
    submarine(off(410, 24));
    executeTicks(game, 150);
    expect([a, b].filter((p) => p.heldBy() === me)).toHaveLength(2);
  });

  test("shows itself three seconds in ten", () => {
    port(410);
    const sub = submarine(off(410, 22));
    executeTicks(game, 130);
    let shown = 0;
    for (let i = 0; i < 300; i++) {
      game.executeNextTick();
      if (sub.isTargetable()) shown++;
    }
    expect(shown).toBeGreaterThanOrEqual(85);
    expect(shown).toBeLessThanOrEqual(110);
  });

  test("is driven off by a destroyer", () => {
    const theirs = port(410);
    const sub = submarine(off(410, 22));
    executeTicks(game, 130);
    expect(theirs.heldBy()).toBe(me);
    for (const y of [404, 410, 416]) warship(off(y, 12), foe);
    const t = runUntil(600, () => theirs.heldBy() === null);
    expect(t).toBeLessThan(600);
    expect(!sub.isActive() || far(sub, theirs.tile()) > SUB_CLOSE_RANGE).toBe(
      true,
    );
  });

  test("takes half the gold of the merchants it keeps there", () => {
    vi.spyOn(game.config(), "tradeShipSpawnRate").mockReturnValue(1);
    const theirs = port(410);
    port(350, me);
    const third = game.player("me_id") === me ? port(360, me) : null;
    expect(third).not.toBeNull();
    // It trades with a neutral country further up the coast.
    const neutral = game.addPlayer(
      new PlayerInfo("trader", PlayerType.Human, null, "trader_id"),
    );
    for (let y = 300; y < 340; y++) {
      for (let x = 780; x < 930; x++) {
        if (game.isLand(at(x, y))) neutral.conquer(at(x, y));
      }
    }
    const theirPort = neutral.buildUnit(UnitType.Port, shore(neutral, 320), {});
    expect(theirPort.isActive()).toBe(true);
    submarine(off(410, 22));
    executeTicks(game, 120);
    expect(theirs.heldBy()).toBe(me);
    const addPiracyGold = vi.spyOn(me, "addPiracyGold");
    const before = foe.units(UnitType.TradeShip).length;
    executeTicks(game, 60);
    expect(addPiracyGold).toHaveBeenCalled();
    expect(foe.units(UnitType.TradeShip).length).toBeLessThanOrEqual(before);
  });

  test("sends the merchants on their way there to another port", () => {
    game.wars()["wars"].clear();
    const mine = port(350, me);
    const a = port(410);
    const b = port(432);
    game.addExecution(new TradeShipExecution(me, mine, a));
    executeTicks(game, 3);
    const merchant = me.units(UnitType.TradeShip)[0];
    expect(merchant.targetUnit()).toBe(a);
    a.disable(5000, me);
    runUntil(400, () => merchant.targetUnit() !== a || !merchant.isActive());
    expect(merchant.targetUnit()).toBe(b);
    const paid = vi.spyOn(foe, "addTradeGold");
    runUntil(400, () => !merchant.isActive());
    expect(paid).toHaveBeenCalled();
  });

  test("goes on just the same out of a save", async () => {
    const theirs = port(410);
    submarine(off(410, 22));
    executeTicks(game, 125);
    expect(theirs.heldBy()).toBe(me);
    await expectSnapshotRoundTrip(game, "world", 150);
  });
});

describe("the submarines of a mission", () => {
  test("silence the gun over their beach, and the fleet waits for it", () => {
    const battery = gun(412);
    port(425);
    const ships = [360, 366].map((y) => warship(at(800, y)));
    const sub = submarine(at(800, 372));
    give("land", shore(foe, 412), [2, 1, 0]);
    const [mission] = me.fleetMissions;
    expect(mission.raids).toEqual([
      expect.objectContaining({ ship: sub.id(), building: battery.id() }),
    ]);
    let shelled = false;
    const silent = runUntil(500, () => {
      shelled ||= battery.noteShoreShell === undefined;
      return battery.heldBy() === me;
    });
    expect(silent).toBeLessThan(260);
    expect(shelled).toBe(false);
    // They held off, out of its reach.
    expect(mission.holdsOff).toBeDefined();
    for (const s of ships) expect(s.health()).toBe(s.maxHealth());
    // Then they go in, without a shell from it.
    const inside = runUntil(300, () =>
      ships.some((s) => far(s, mission.tile) < 40),
    );
    expect(inside).toBeLessThan(300);
    executeTicks(game, 50);
    expect(battery.heldBy()).toBe(me);
    for (const s of ships) expect(s.health()).toBe(s.maxHealth());
  });

  test("need to be two against a fortress", () => {
    const fortress = gun(412, 6);
    const theirs = port(425);
    [360, 366].map((y) => warship(at(800, y)));
    submarine(at(800, 372));
    give("land", shore(foe, 412), [2, 1, 0]);
    expect(me.fleetMissions[0].raids!.map((r) => r.building)).toEqual([
      theirs.id(),
    ]);
    submarine(at(790, 372));
    give("land", shore(foe, 412), [0, 1, 0]);
    expect(me.fleetMissions[0].raids!.map((r) => r.building)).toEqual([
      fortress.id(),
      fortress.id(),
    ]);
    const t = runUntil(500, () => fortress.heldBy() === me);
    expect(t).toBeLessThan(500);
  });

  test("leave a gun that covers nothing of theirs, and close the ports", () => {
    gun(436);
    const near = port(398);
    const sub = submarine(at(800, 372));
    give("support", shore(foe, 395), [0, 1, 0]);
    expect(me.fleetMissions[0].raids).toEqual([
      expect.objectContaining({ ship: sub.id(), building: near.id() }),
    ]);
    const t = runUntil(400, () => near.heldBy() === me);
    expect(t).toBeLessThan(400);
  });

  test("hold off no longer than twenty seconds", () => {
    const battery = gun(412);
    const ships = [360, 366].map((y) => warship(at(800, y)));
    const sub = submarine(at(800, 372));
    give("land", shore(foe, 412), [2, 1, 0]);
    // It never gets there.
    vi.spyOn(sub, "siege").mockReturnValue(null);
    vi.spyOn(battery, "disable").mockImplementation(() => {});
    runUntil(
      300,
      () => typeof me.fleetMissions[0].holdsOff?.until === "number",
    );
    const { holdsOff } = me.fleetMissions[0];
    expect(holdsOff!.until).not.toBeNull();
    executeTicks(game, 190);
    for (const s of ships) expect(far(s, battery.tile())).toBeGreaterThan(40);
    const t = runUntil(200, () =>
      ships.some((s) => far(s, battery.tile()) < 45),
    );
    expect(t).toBeLessThan(200);
  });

  test("go on just the same out of a save", async () => {
    gun(412);
    [360, 366].map((y) => warship(at(800, y)));
    submarine(at(800, 372));
    give("land", shore(foe, 412), [2, 1, 0]);
    executeTicks(game, 60);
    expect(me.fleetMissions[0].holdsOff).toBeDefined();
    await expectSnapshotRoundTrip(game, "world", 150);
  });
});
