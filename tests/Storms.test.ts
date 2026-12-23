import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  PlayerInfo,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { GameUpdateType } from "@sovnation/engine-api/game/GameUpdates";
import {
  type ActiveWorldEvent,
  inWorldEvent,
  WorldEventKind,
} from "@sovnation/engine-lib/game/WorldEvents";
import { AircraftCarrierExecution } from "@sovnation/engine/execution/air/AircraftCarrierExecution";
import { MoveWarshipExecution } from "@sovnation/engine/execution/MoveWarshipExecution";
import { SeasonExecution } from "@sovnation/engine/execution/SeasonExecution";
import { SubmarineExecution } from "@sovnation/engine/execution/SubmarineExecution";
import { TradeShipExecution } from "@sovnation/engine/execution/TradeShipExecution";
import { TransportShipExecution } from "@sovnation/engine/execution/TransportShipExecution";
import { WarshipExecution } from "@sovnation/engine/execution/WarshipExecution";
import { WorldEventsExecution } from "@sovnation/engine/execution/WorldEventsExecution";
import type { Game, Player, Unit } from "@sovnation/engine/game/Game";
import { worldEvents } from "@sovnation/engine/game/WorldEventState";
import { snapshotGame } from "@sovnation/engine/snapshot/GameSnapshot";
import { beforeEach, describe, expect, test } from "vitest";
import { diffSnapshots } from "./util/Snapshot";
import { executeTicks } from "./util/utils";
import { AUTUMN, resumed, setupSeasons, tileNear } from "./util/Winter";

/**
 * SovNation: ships and the storms (execution/utils/Storms.ts), on the real
 * Earth: they go round, wait, or go through, whichever costs them least.
 */
type Place = [lon: number, lat: number];
const NEW_YORK: Place = [-74, 40.5];
const LISBON: Place = [-9, 38.7];
const MARSEILLE: Place = [5, 43.3];
const HAIFA: Place = [35, 32];

let game: Game;
let me: Player;
let them: Player;
let events: WorldEventsExecution;

beforeEach(async () => {
  game = await setupSeasons(
    [
      new PlayerInfo("me", PlayerType.Human, "me_client", "me_id"),
      new PlayerInfo("them", PlayerType.Human, "them_client", "them_id"),
    ],
    AUTUMN,
    undefined,
    false,
    true,
  );
  me = game.player("me_id");
  them = game.player("them_id");
  events = new WorldEventsExecution(7);
  game.addExecution(events, new SeasonExecution());
  executeTicks(game, 2);
});

const sea = ([lon, lat]: Place) =>
  tileNear(game, lon, lat, (t) => game.isWater(t) && !game.isShoreline(t));

function port(p: Player, [lon, lat]: Place): Unit {
  const at = tileNear(
    game,
    lon,
    lat,
    (t) => game.isLand(t) && game.isOceanShore(t),
  );
  p.conquer(at);
  return p.buildUnit(UnitType.Port, at, {});
}

function merchant(from: Place, to: Place): Unit {
  game.addExecution(new TradeShipExecution(me, port(me, from), port(them, to)));
  executeTicks(game, 2);
  return me.units(UnitType.TradeShip)[0];
}

function storm(kind: WorldEventKind, at: Place): ActiveWorldEvent {
  expect(events.force(kind, game.ticks(), sea(at))).toBe(null);
  return worldEvents(game).find((e) => e.kind === kind)!;
}

/** One that goes from one place to the other, whatever the region. */
function stormFrom(from: Place, to: Place): void {
  const now = game.ticks();
  worldEvents(game).push({
    id: 100,
    kind: WorldEventKind.SeaStorm,
    region: 0,
    tile: sea(from),
    to: sea(to),
    radius: 70,
    warnAt: now,
    startAt: now + 50,
    endAt: now + 950,
  });
}

/** Follows a ship until it is gone, or `most` ticks have passed. */
function follow(ship: Unit, most = 3000) {
  const wake: TileRef[] = [ship.tile()];
  const heard: string[] = [];
  let inside = 0;
  let still = 0;
  let ticks = 0;
  while (ship.isActive() && ticks < most) {
    const updates = game.executeNextTick();
    heard.push(
      ...updates[GameUpdateType.DisplayEvent].map(({ message }) => message),
    );
    ticks++;
    const at = ship.tile();
    if (at === wake[wake.length - 1]) still++;
    wake.push(at);
    const now = game.ticks();
    if (worldEvents(game).some((e) => inWorldEvent(game.map(), e, at, now))) {
      inside++;
    }
  }
  return { wake, heard, inside, still, ticks };
}

/** How far a wake goes from the straight line between its ends, all along. */
function swing(wake: readonly TileRef[]): number[] {
  const [a, b] = [wake[0], wake[wake.length - 1]];
  const dx = game.x(b) - game.x(a);
  const dy = game.y(b) - game.y(a);
  const far = Math.hypot(dx, dy);
  return wake.map(
    (t) => ((game.y(t) - game.y(a)) * dx - (game.x(t) - game.x(a)) * dy) / far,
  );
}

describe("a merchant", () => {
  test("goes round a storm in one wide curve, taken early", () => {
    const ship = merchant(NEW_YORK, LISBON);
    const home = port(them, LISBON).tile();
    executeTicks(game, 100);
    const left = game.manhattanDist(ship.tile(), home);
    storm(WorldEventKind.SeaStorm, [-45, 42]);
    const { wake, inside, still, ticks } = follow(ship);
    expect(wake[wake.length - 1]).toBe(home);
    expect(inside).toBe(0);
    expect(still).toBeLessThan(3);
    // A tenth more, at the most.
    expect(ticks).toBeLessThan(left * 1.1);
    // Out once, back once: no zigzag.
    const off = swing(wake);
    const widest = off.reduce(
      (w, d, i) => (Math.abs(d) > Math.abs(off[w]) ? i : w),
      0,
    );
    expect(Math.abs(off[widest])).toBeGreaterThan(20);
    for (let i = 20; i < off.length; i += 20) {
      const [before, after] = [Math.abs(off[i - 20]), Math.abs(off[i])];
      if (i <= widest) expect(after).toBeGreaterThan(before - 2);
      else if (i - 20 >= widest) expect(after).toBeLessThan(before + 2);
    }
  });

  test("sails where the storm is not yet, or no more", () => {
    const ship = merchant(LISBON, NEW_YORK);
    executeTicks(game, 20);
    // Across its way, but gone north by the time it comes there.
    stormFrom([-45, 40], [-45, 63]);
    const { wake, inside } = follow(ship);
    expect(inside).toBe(0);
    for (const off of swing(wake)) expect(Math.abs(off)).toBeLessThan(12);
  });

  test("waits out at sea where there is no way round", () => {
    const ship = merchant(MARSEILLE, HAIFA);
    const e = storm(WorldEventKind.SeaStorm, [14, 38]);
    const { inside, still, ticks, wake } = follow(ship);
    expect(inside).toBe(0);
    expect(still).toBeGreaterThan(200);
    expect(ticks).toBeLessThan(e.endAt - e.startAt + 600);
    // It lies once, in one place.
    const halt = wake.findIndex((t, i) => t === wake[i + 20]);
    expect(wake[halt + still - 5]).toBe(wake[halt]);
  });

  test("goes through the edge of one rather than wait", () => {
    const ship = merchant(MARSEILLE, HAIFA);
    executeTicks(game, 300);
    // Right on it, with a short way out ahead.
    storm(WorldEventKind.SeaStorm, [
      (game.x(ship.tile()) / game.width()) * 360 - 184,
      33.5,
    ]);
    const { still } = follow(ship);
    expect(still).toBeLessThan(5);
  });

  test("stays in its port while a storm is over it, and none is lost", () => {
    storm(WorldEventKind.SeaStorm, MARSEILLE);
    executeTicks(game, 60);
    const ship = merchant(MARSEILLE, HAIFA);
    const quay = ship.tile();
    executeTicks(game, 200);
    expect(ship.isActive()).toBe(true);
    expect(ship.tile()).toBe(quay);
    const { ticks, wake } = follow(ship);
    expect(game.isOceanShore(wake[wake.length - 1])).toBe(true);
    expect(ticks).toBeLessThan(1500);
  });
});

describe("a boat full of soldiers", () => {
  function barge(from: Place, to: Place): Unit {
    me.conquer(port(me, from).tile());
    me.setTroops(100_000);
    const beach = port(them, to).tile();
    game.addExecution(new TransportShipExecution(me, beach, 20_000, true));
    executeTicks(game, 2);
    return me.units(UnitType.TransportShip)[0];
  }

  test("goes round it, and lands with all its men", () => {
    const boat = barge([-9.6, 30.4], [-17.4, 14.7]);
    storm(WorldEventKind.Hurricane, [-19, 23]);
    const men = boat.troops();
    const { inside, still } = follow(boat, 700);
    expect(inside).toBe(0);
    expect(still).toBeLessThan(5);
    expect(boat.troops()).toBe(men);
  });

  test("sent over a short crossing, it goes, and its owner knows the price", () => {
    storm(WorldEventKind.SeaStorm, [9, 40]);
    executeTicks(game, 60);
    const boat = barge([9.8, 41.2], [9.3, 41.5]);
    const { heard, ticks } = follow(boat, 900);
    expect(ticks).toBeLessThan(400);
    expect(heard).not.toContain("events_display.boat_waits_storm");
  });

  test("waits where there is no way round, and its owner knows", () => {
    const boat = barge(MARSEILLE, HAIFA);
    storm(WorldEventKind.SeaStorm, [14, 38]);
    const men = boat.troops();
    const { inside, still, heard } = follow(boat);
    expect(inside).toBe(0);
    expect(still).toBeGreaterThan(200);
    expect(boat.troops()).toBe(men);
    expect(
      heard.filter((m) => m === "events_display.boat_waits_storm").length,
    ).toBe(1);
  });
});

describe("a ship of war", () => {
  const sailor = (type: UnitType, at: Place, station = at) => {
    const tile = sea(at);
    const ship = me.buildUnit(type as UnitType.Warship, tile, {
      patrolTile: sea(station),
    });
    game.addExecution(
      type === UnitType.Warship
        ? new WarshipExecution(ship)
        : type === UnitType.Submarine
          ? new SubmarineExecution(ship)
          : new AircraftCarrierExecution(ship),
    );
    return ship;
  };
  const TYPES = [
    UnitType.Warship,
    UnitType.Submarine,
    UnitType.AircraftCarrier,
  ];

  test.each(TYPES)("on its way far off, it goes round it (%s)", (type) => {
    const ship = sailor(type, [-60, 38], [-14, 40]);
    executeTicks(game, 20);
    storm(WorldEventKind.SeaStorm, [-42, 38]);
    const whole = ship.health();
    const { inside } = follow(ship, 700);
    expect(inside).toBe(0);
    expect(ship.health()).toBe(whole);
    const post = ship.warshipState().patrolTile!;
    expect(game.manhattanDist(ship.tile(), post)).toBeLessThan(60);
  });

  test.each(TYPES)("on station, it steps aside and comes back (%s)", (type) => {
    const ship = sailor(type, [-42, 40]);
    executeTicks(game, 50);
    const e = storm(WorldEventKind.SeaStorm, [-42, 38]);
    const whole = ship.health();
    const { inside } = follow(ship, e.endAt - game.ticks());
    // Announced five seconds before, right over it.
    expect(inside).toBeLessThan(type === UnitType.AircraftCarrier ? 150 : 50);
    expect(ship.health()).toBeGreaterThan(whole * 0.9);
    follow(ship, 600);
    expect(
      game.manhattanDist(ship.tile(), ship.warshipState().patrolTile!),
    ).toBeLessThan(60);
  });

  // Between Crete and Africa there is no way round.
  test.each([
    ["sound, it goes through", 0],
    ["badly hurt, it waits", 680],
  ])("where it can't go round: %s", (_, damage) => {
    // No port to mend in: it goes on to its station all the same.
    const ship = sailor(UnitType.Warship, [2, 40], [33.5, 33]);
    ship.modifyHealth(-damage);
    executeTicks(game, 5);
    storm(WorldEventKind.SeaStorm, [22, 35]);
    const { inside } = follow(ship, 300);
    if (damage === 0) expect(inside).toBeGreaterThan(10);
    else expect(inside).toBe(0);
    expect(ship.health()).toBeGreaterThan(damage === 0 ? 900 : 320);
  });

  test("sent into it by its owner, it goes, and they are warned", () => {
    const ship = sailor(UnitType.Warship, [-60, 38]);
    executeTicks(game, 20);
    storm(WorldEventKind.SeaStorm, [-42, 38]);
    const there = sea([-38, 39]);
    game.addExecution(new MoveWarshipExecution(me, [ship.id()], there));
    const { inside, heard } = follow(ship, 400);
    expect(inside).toBeGreaterThan(100);
    expect(game.manhattanDist(ship.tile(), there)).toBeLessThan(40);
    expect(
      heard.filter((m) => m === "events_display.ship_through_storm").length,
    ).toBe(1);
  });
});

test("a game saved in a storm goes on the same", async () => {
  merchant(NEW_YORK, LISBON);
  merchant(MARSEILLE, HAIFA);
  executeTicks(game, 60);
  storm(WorldEventKind.SeaStorm, [-45, 42]);
  storm(WorldEventKind.Hurricane, [14, 37]);
  executeTicks(game, 150);
  const again = await resumed(game, true);
  for (let i = 0; i < 400; i++) {
    game.executeNextTick();
    again.executeNextTick();
  }
  expect(diffSnapshots(snapshotGame(game), snapshotGame(again))).toEqual([]);
});
