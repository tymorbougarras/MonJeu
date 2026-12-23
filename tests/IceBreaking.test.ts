import { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  PlayerInfo,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import {
  GameUpdateType,
  type GameUpdateViewData,
} from "@sovnation/engine-api/game/GameUpdates";
import { AircraftCarrierExecution } from "@sovnation/engine/execution/air/AircraftCarrierExecution";
import { BomberExecution } from "@sovnation/engine/execution/air/BomberExecution";
import { BombRunExecution } from "@sovnation/engine/execution/air/BombRunExecution";
import { MoveWarshipExecution } from "@sovnation/engine/execution/MoveWarshipExecution";
import { NukeExecution } from "@sovnation/engine/execution/NukeExecution";
import { CoastalStrikeExecution } from "@sovnation/engine/execution/strike/CoastalStrikeExecution";
import { TransportShipExecution } from "@sovnation/engine/execution/TransportShipExecution";
import { WarshipExecution } from "@sovnation/engine/execution/WarshipExecution";
import { Execution, Game, Player, Unit } from "@sovnation/engine/game/Game";
import { beforeEach, describe, expect, test } from "vitest";
import { SeaIce } from "../src/client/view/SeaIce";
import { executeTicks } from "./util/utils";
import {
  DEEP_WINTER,
  resumed,
  setupSeasons,
  SUMMER,
  tileNear,
  turnTo,
} from "./util/Winter";

/**
 * SovNation: the counter to the ice. Bombs break it, carriers go through at
 * full speed, warships slowly; the way stays open until the thaw.
 */
let game: Game;
let me: Player;
let them: Player;

beforeEach(async () => {
  game = await setupSeasons(
    [
      new PlayerInfo("me", PlayerType.Human, null, "me_id"),
      new PlayerInfo("them", PlayerType.Human, null, "them_id"),
    ],
    DEEP_WINTER,
  );
  me = game.player("me_id");
  them = game.player("them_id");
});

const water = (lon: number, lat: number, off = 2, g = game) =>
  tileNear(g, lon, lat, (t) => g.isWater(t) && g.magnitude(t) >= off);
/** Land on the coast of a great sea, frozen or not. */
const coast = (lon: number, lat: number) =>
  tileNear(
    game,
    lon,
    lat,
    (t) =>
      game.isShore(t) &&
      game.isLand(t) &&
      game.neighbors(t).some((n) => game.isOcean(n)),
  );

const HELSINKI: [number, number] = [25, 60.2];
const GULF: [number, number] = [26.5, 60];
/** Wide enough for two bombers side by side. */
const BOTHNIA: [number, number] = [20, 62];
/** The south shore of the gulf, as the map draws it. */
const TALLINN: [number, number] = [24.8, 57.9];
const GDANSK: [number, number] = [18.5, 54.8];
const SOUTH_BALTIC: [number, number] = [18.5, 55.5];

function until(done: () => boolean, ticks: number): number {
  for (let i = 0; i < ticks; i++) {
    if (done()) return i;
    game.executeNextTick();
  }
  expect(done()).toBe(true);
  return ticks;
}

function ship(p: Player, type: UnitType, tile: TileRef): Unit {
  const unit = p.buildUnit(type, tile, { patrolTile: tile } as never);
  game.addExecution(
    type === UnitType.AircraftCarrier
      ? new AircraftCarrierExecution(unit)
      : new WarshipExecution(unit),
  );
  return unit;
}

function send(unit: Unit, tile: TileRef) {
  game.addExecution(new MoveWarshipExecution(unit.owner(), [unit.id()], tile));
}

/** How long a ship takes from the south of the Baltic to the frozen gulf. */
function crossing(type: UnitType, minute: number): number {
  turnTo(game, minute);
  executeTicks(game, 2);
  const unit = ship(me, type, water(...SOUTH_BALTIC));
  executeTicks(game, 2);
  const gulf = water(...GULF);
  send(unit, gulf);
  const ticks = until(() => game.manhattanDist(unit.tile(), gulf) <= 4, 6000);
  // Out of the way of the next one.
  unit.delete(false);
  return ticks;
}

/** How much ice is broken on Earth, in tiles. */
function brokenTiles(): number {
  let n = 0;
  for (let t = 0; t < game.width() * game.height(); t++) {
    if (game.isBrokenIce(t)) n++;
  }
  return n;
}

describe("bombs", () => {
  function bomb(type: UnitType.AtomBomb | UnitType.HydrogenBomb, at: TileRef) {
    const silo = coast(...GDANSK);
    me.conquer(silo);
    me.buildUnit(UnitType.MissileSilo, silo, {});
    game.addExecution(new NukeExecution(type, me, at));
    until(() => me.units(type).length > 0, 10);
    until(() => me.units(type).length === 0, 600);
    executeTicks(game, 3);
  }

  test("open the ice over their blast until the thaw, not next winter", () => {
    const at = water(...GULF);
    const far = water(22.5, 63.6);
    expect(game.isSolidIce(at)).toBe(true);
    bomb(UnitType.AtomBomb, at);
    expect(game.isClosedWater(at)).toBe(false);
    expect(game.isBrokenIce(at)).toBe(true);
    const outer = game.config().nukeMagnitudes(UnitType.AtomBomb).outer;
    for (let dx = -outer + 2; dx < outer - 1; dx += 2) {
      const t = at + dx;
      if (game.isWater(t)) expect(game.isClosedWater(t)).toBe(false);
    }
    expect(game.isClosedWater(far)).toBe(true);
    // The coldest of the winter doesn't close it again.
    turnTo(game, DEEP_WINTER + 1);
    executeTicks(game, 3);
    expect(game.isClosedWater(at)).toBe(false);
    // Thawed, then frozen again a year later: whole.
    turnTo(game, SUMMER);
    executeTicks(game, 3);
    expect(game.isBrokenIce(at)).toBe(false);
    turnTo(game, DEEP_WINTER);
    executeTicks(game, 3);
    expect(game.isSolidIce(at)).toBe(true);
    expect(game.isClosedWater(at)).toBe(true);
  });

  test("a landing goes through the hole", () => {
    // Across the gulf, frozen from one shore to the other.
    const from = coast(...HELSINKI);
    const to = coast(...TALLINN);
    me.conquer(from);
    them.conquer(to);
    me.addTroops(10_000);
    expect(me.canBuild(UnitType.TransportShip, to)).toBe(false);
    game.breakIce(from, 60, UnitType.HydrogenBomb);
    executeTicks(game, 3);
    expect(me.canBuild(UnitType.TransportShip, to)).not.toBe(false);
    game.addExecution(new TransportShipExecution(me, to, 5000, true));
    until(() => game.owner(to) === me, 600);
  });

  test("bombers open a wide way side by side, and declare no war", () => {
    const base = coast(...GDANSK);
    me.conquer(base);
    them.conquer(coast(...TALLINN));
    me.buildUnit(UnitType.Airport, base, {});
    // An airport of one level holds two.
    for (let i = 0; i < 2; i++) {
      game.addExecution(new BomberExecution(me, base, true));
    }
    executeTicks(game, 3);
    const at = water(...BOTHNIA);
    game.addExecution(new BombRunExecution(me, at));
    until(() => game.isBrokenIce(at), 600);
    executeTicks(game, 60);
    // Hardly any of the two holes is lost on the other.
    expect(brokenTiles()).toBeGreaterThan(150);
    expect(game.isClosedWater(at)).toBe(false);
    expect(me.relation(them)).toBe(them.relation(me));
  });

  test("so do submarines' missiles", () => {
    const sub = me.buildUnit(UnitType.Submarine, water(...SOUTH_BALTIC), {
      patrolTile: water(...SOUTH_BALTIC),
    });
    me.addGold(10_000_000n);
    const at = tileNear(game, 21, 58.5, (t) => game.isSolidIce(t));
    expect(game.euclideanDistSquared(sub.tile(), at)).toBeLessThan(120 ** 2);
    game.addExecution(new CoastalStrikeExecution(me, at));
    until(() => game.isBrokenIce(at), 300);
    executeTicks(game, 40);
    expect(brokenTiles()).toBeGreaterThan(200);
  });

  test("a bomber finds nothing to do on open water", () => {
    const base = coast(...GDANSK);
    me.conquer(base);
    const airport = me.buildUnit(UnitType.Airport, base, {});
    const bomber = me.buildUnit(UnitType.Bomber, base, { targetUnit: airport });
    game.addExecution(new BombRunExecution(me, water(...SOUTH_BALTIC)));
    executeTicks(game, 3);
    expect(bomber.targetTile()).toBeUndefined();
  });

  test("on open water they do nothing to the sea", () => {
    const at = water(4, 54);
    const told = game.breakIce(at, 30, UnitType.AtomBomb);
    expect(told).toBe(false);
    turnTo(game, DEEP_WINTER + 0.5);
    executeTicks(game, 3);
    expect(game.isBrokenIce(at)).toBe(false);
  });
});

describe("carriers", () => {
  test("cross the ice as fast as open water", async () => {
    const summer = crossing(UnitType.AircraftCarrier, SUMMER);
    const winter = crossing(UnitType.AircraftCarrier, DEEP_WINTER);
    expect(winter).toBeLessThan(summer * 1.1);
  }, 30_000);

  test("leave a wide way behind them, for the boats", () => {
    const openShore = (t: TileRef) =>
      game.isShore(t) &&
      game.isLand(t) &&
      (game.getWaterComponentSize(t) ?? 0) > 100_000;
    me.conquer(tileNear(game, ...GDANSK, openShore));
    const beach = coast(...TALLINN);
    them.conquer(beach);
    me.addTroops(10_000);
    executeTicks(game, 2);
    expect(me.canBuild(UnitType.TransportShip, beach)).toBe(false);
    const carrier = ship(me, UnitType.AircraftCarrier, water(...SOUTH_BALTIC));
    // Right off the beach.
    const off = game.neighbors(beach).find((t) => game.isWater(t))!;
    executeTicks(game, 2);
    send(carrier, off);
    until(() => carrier.tile() === off, 3000);
    // The way behind a ship opens to the others within ten seconds.
    executeTicks(game, 105);
    expect(me.canBuild(UnitType.TransportShip, beach)).not.toBe(false);
    game.addExecution(new TransportShipExecution(me, beach, 5000, true));
    until(() => game.owner(beach) === me, 1500);
  }, 30_000);

  test("keep their basin open when the sea freezes around them", () => {
    turnTo(game, SUMMER);
    executeTicks(game, 2);
    const at = water(...GULF);
    const carrier = ship(me, UnitType.AircraftCarrier, at);
    executeTicks(game, 5);
    turnTo(game, DEEP_WINTER);
    executeTicks(game, 40);
    expect(carrier.tile()).toBe(at);
    expect(game.isClosedWater(at)).toBe(false);
    send(carrier, water(...SOUTH_BALTIC));
    until(() => !game.isBrokenIce(carrier.tile()), 3000);
  });
});

describe("warships", () => {
  test("cross it three times slower than a carrier, and break less", () => {
    const winter = crossing(UnitType.Warship, DEEP_WINTER);
    const narrow = brokenTiles();
    turnTo(game, SUMMER);
    executeTicks(game, 3);
    const carrier = crossing(UnitType.AircraftCarrier, DEEP_WINTER);
    const wide = brokenTiles();
    expect(narrow).toBeGreaterThan(50);
    expect(wide).toBeGreaterThan(narrow * 2);
    expect(winter).toBeGreaterThan(carrier * 1.5);
  }, 60_000);

  test("take six ticks a tile there, and one in a way already open", () => {
    const [from, to] = [water(22.5, 59.3), water(28.5, 59.7)];
    const first = ship(me, UnitType.Warship, from);
    executeTicks(game, 2);
    const pace = (unit: Unit, ticks: number) => {
      const start = unit.tile();
      executeTicks(game, ticks);
      return game.manhattanDist(start, unit.tile());
    };
    send(first, to);
    executeTicks(game, 10);
    expect(pace(first, 60)).toBe(10);
    until(() => first.tile() === to, 1500);
    executeTicks(game, 25);
    const second = ship(me, UnitType.Warship, from);
    executeTicks(game, 1);
    send(second, to);
    executeTicks(game, 3);
    expect(pace(second, 20)).toBeGreaterThan(15);
  }, 30_000);

  test("lie where they were sent until the thaw, and after it", () => {
    const gulf = water(...GULF);
    const unit = ship(me, UnitType.Warship, water(23.2, 59.7));
    executeTicks(game, 2);
    send(unit, gulf);
    until(() => unit.tile() === gulf, 2000);
    executeTicks(game, 200);
    expect(game.manhattanDist(unit.tile(), gulf)).toBeLessThan(12);
    turnTo(game, 23);
    executeTicks(game, 60);
    expect(game.manhattanDist(unit.tile(), gulf)).toBeLessThan(12);
    // Free to go again.
    const home = water(23.2, 59.7);
    send(unit, home);
    expect(until(() => unit.tile() === home, 400)).toBeLessThan(400);
  });

  test("caught, one gets out by itself", () => {
    turnTo(game, SUMMER);
    executeTicks(game, 2);
    const unit = ship(me, UnitType.Warship, water(22, 59.3));
    executeTicks(game, 5);
    turnTo(game, DEEP_WINTER);
    executeTicks(game, 1);
    expect(game.isIcebound(unit.tile()) || game.isBrokenIce(unit.tile())).toBe(
      true,
    );
    until(
      () => !game.isClosedWater(unit.tile()) && !game.isBrokenIce(unit.tile()),
      2500,
    );
    // Out, it stays out.
    executeTicks(game, 200);
    expect(game.isClosedWater(unit.tile())).toBe(false);
  }, 30_000);

  test("on patrol they leave the ice alone", () => {
    turnTo(game, DEEP_WINTER);
    const unit = ship(me, UnitType.Warship, water(...SOUTH_BALTIC));
    executeTicks(game, 1500);
    expect(unit.isActive()).toBe(true);
    expect(brokenTiles()).toBe(0);
  }, 30_000);
});

describe("the screen", () => {
  test("knows what is frozen and what is broken as the engine does", () => {
    const seen = new SeaIce(game.map(), game.config());
    const play = (ticks: number) => {
      for (let i = 0; i < ticks; i++) {
        const tick = game.ticks();
        const updates = game.executeNextTick();
        seen.update({ tick, updates } as unknown as GameUpdateViewData, []);
      }
    };
    const same = () => {
      for (let t = 0; t < game.width() * game.height(); t += 3) {
        if (
          seen.isSolid(t) !== game.isSolidIce(t) ||
          seen.isBroken(t) !== game.isBrokenIce(t)
        ) {
          expect.unreachable(`tile ${t}`);
        }
      }
    };
    const carrier = ship(me, UnitType.AircraftCarrier, water(...SOUTH_BALTIC));
    play(2);
    send(carrier, water(...GULF));
    play(300);
    // Within a tick, as all that breaks it: what happens between two is not told.
    const bang = water(22.5, 63.6);
    let left = 1;
    game.addExecution({
      init: () => {},
      tick: () => {
        game.breakIce(bang, 20, UnitType.AtomBomb);
        left--;
      },
      isActive: () => left > 0,
      activeDuringSpawnPhase: () => false,
    } as unknown as Execution);
    play(30);
    expect(seen.brokenCells().size).toBeGreaterThan(200);
    same();
    turnTo(game, 20);
    play(260);
    same();
    turnTo(game, SUMMER);
    play(260);
    expect(seen.brokenCells().size).toBe(0);
    same();
  });
});

describe("a saved game", () => {
  test("goes on the same with the ice half broken", async () => {
    const carrier = ship(me, UnitType.AircraftCarrier, water(...SOUTH_BALTIC));
    const warship = ship(me, UnitType.Warship, water(23.2, 59.7));
    executeTicks(game, 2);
    send(carrier, water(...GULF));
    send(warship, water(25.5, 59.8));
    executeTicks(game, 507);
    expect(game.isBrokenIce(warship.tile())).toBe(true);
    const again = await resumed(game);
    again.queueViewResync();
    // What is drawn of it is told again.
    const cells = new Set<number>();
    for (const u of again.executeNextTick()[GameUpdateType.IceBroken]) {
      for (const c of u.cells) cells.add(c);
    }
    expect(cells.size).toBeGreaterThan(20);
    game.executeNextTick();
    for (let i = 0; i < 400; i++) {
      game.executeNextTick();
      again.executeNextTick();
    }
    const hash = (g: Game) => (g as unknown as { hash(): number }).hash();
    expect(hash(again)).toBe(hash(game));
    for (const unit of [carrier, warship]) {
      const same = again.player("me_id").units(unit.type())[0];
      expect(same.tile()).toBe(unit.tile());
    }
    for (let t = 0; t < game.width() * game.height(); t += 3) {
      if (
        game.isClosedWater(t) !== again.isClosedWater(t) ||
        game.isBrokenIce(t) !== again.isBrokenIce(t)
      ) {
        expect.unreachable(`tile ${t}`);
      }
    }
  }, 60_000);
});
