import { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  PlayerInfo,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { GameUpdateType } from "@sovnation/engine-api/game/GameUpdates";
import type { GameMapImpl } from "@sovnation/engine-lib/game/GameMapImpl";
import { unpackMotionPlans } from "@sovnation/engine-lib/game/MotionPlans";
import {
  isIce,
  SEASON_STEP,
  seasonAt,
} from "@sovnation/engine-lib/game/Seasons";
import { readVersioned } from "@sovnation/engine-lib/snapshot/SnapshotType";
import { MoveWarshipExecution } from "@sovnation/engine/execution/MoveWarshipExecution";
import { PortExecution } from "@sovnation/engine/execution/PortExecution";
import { SeasonExecution } from "@sovnation/engine/execution/SeasonExecution";
import { TradeShipExecution } from "@sovnation/engine/execution/TradeShipExecution";
import { TransportShipExecution } from "@sovnation/engine/execution/TransportShipExecution";
import { WarshipExecution } from "@sovnation/engine/execution/WarshipExecution";
import { Game, Player, Unit } from "@sovnation/engine/game/Game";
import { NOTHING_CLOSED, SeaChart } from "@sovnation/engine/game/SeaChart";
import { WaterManagerSnapshot } from "@sovnation/engine/game/WaterManager";
import {
  type AbstractGraph,
  AbstractGraphBuilder,
} from "@sovnation/engine/pathfinding/algorithms/AbstractGraph";
import { ConnectedComponents } from "@sovnation/engine/pathfinding/algorithms/ConnectedComponents";
import {
  PathFinding,
  WaterPathFinder,
} from "@sovnation/engine/pathfinding/PathFinder";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { declareWar, executeTicks } from "./util/utils";
import {
  AUTUMN,
  DEEP_WINTER,
  resumed,
  setupSeasons,
  SUMMER,
  tileNear,
  turnTo,
} from "./util/Winter";

/**
 * SovNation: what the winter does to ships, on the real Earth. Water under
 * ice is closed to them (SeaChart), and theirs is the only map that changes.
 */
let game: Game;
let me: Player;
let them: Player;

beforeEach(async () => {
  game = await setupSeasons([
    new PlayerInfo("me", PlayerType.Human, null, "me_id"),
    new PlayerInfo("them", PlayerType.Human, null, "them_id"),
  ]);
  me = game.player("me_id");
  them = game.player("them_id");
});

const coast = (lon: number, lat: number) =>
  tileNear(
    game,
    lon,
    lat,
    (t) =>
      game.isShore(t) &&
      game.isLand(t) &&
      (game.getWaterComponentSize(t) ?? 0) > 100_000,
  );
/** Water of the open sea, `off` tiles from any coast. */
const water = (lon: number, lat: number, off = 2) =>
  tileNear(game, lon, lat, (t) => game.isWater(t) && game.magnitude(t) >= off);

const HELSINKI: [number, number] = [25, 60.2];
const TALLINN: [number, number] = [24.8, 59.4];
const AMSTERDAM: [number, number] = [4.3, 52.2];
const NEWCASTLE: [number, number] = [-1.4, 55];

function port(p: Player, [lon, lat]: [number, number]): Unit {
  const tile = coast(lon, lat);
  p.conquer(tile);
  const unit = p.buildUnit(UnitType.Port, tile, {});
  game.addExecution(new PortExecution(unit));
  return unit;
}

function until(done: () => boolean, ticks: number): number {
  for (let i = 0; i < ticks; i++) {
    if (done()) return i;
    game.executeNextTick();
  }
  expect(done()).toBe(true);
  return ticks;
}

describe("the chart of the seas", () => {
  test("what is closed to ships is what is drawn as ice, tile by tile", () => {
    for (const minute of [SUMMER, 9, DEEP_WINTER, 18, 23]) {
      turnTo(game, minute);
      game.executeNextTick();
      const season = game.config().seasonAt(game.ticks() - 1)!;
      let ice = 0;
      let wrong = 0;
      for (let t = 0; t < game.width() * game.height(); t++) {
        const closed = game.isClosedWater(t) && !game.isDrawnIsle(t);
        if (closed) ice++;
        if (closed !== isIce(game.map(), t, season)) wrong++;
      }
      expect(wrong).toBe(0);
      expect(ice).toBeGreaterThan(10_000);
    }
  });

  test("the Earth itself doesn't change: the coast is still a coast", () => {
    const tile = water(...HELSINKI, 1);
    const before = game.terrainByte(tile);
    turnTo(game, DEEP_WINTER);
    game.executeNextTick();
    expect(game.isClosedWater(tile)).toBe(true);
    expect(game.isWater(tile)).toBe(true);
    expect(game.terrainByte(tile)).toBe(before);
  });

  test("the gulf of Finland is cut off in winter, joined again in spring", () => {
    const a = coast(...HELSINKI);
    const b = coast(...AMSTERDAM);
    const route = () => PathFinding.Water(game).findPath(a, b);
    expect(route()).not.toBeNull();
    const sea = game.getWaterComponent(b)!;
    expect(game.hasWaterComponent(a, sea)).toBe(true);

    turnTo(game, DEEP_WINTER);
    game.executeNextTick();
    expect(route()).toBeNull();
    expect(game.getWaterComponent(a)).toBeNull();
    expect(game.joinedInSummer(a, b)).toBe(true);

    turnTo(game, 23);
    game.executeNextTick();
    expect(route()).not.toBeNull();
    expect(game.hasWaterComponent(a, game.getWaterComponent(b)!)).toBe(true);
  });

  test("no route ever crosses the ice", () => {
    turnTo(game, DEEP_WINTER);
    game.executeNextTick();
    const ports: [number, number][] = [
      AMSTERDAM,
      NEWCASTLE,
      [10, 63], // Norway, open all winter
      [33, 69], // Murmansk
      [-70, 42], // Boston
      [-22, 64], // Iceland
      [-135, 57], // Alaska's south coast
      [140, 35], // Japan
      [18.5, 54.8], // the south of the Baltic
    ];
    const pf = PathFinding.Water(game);
    let found = 0;
    for (const from of ports) {
      for (const to of ports) {
        if (from === to) continue;
        const route = pf.findPath(coast(...from), coast(...to));
        if (route === null) continue;
        found++;
        // Its ends may lie one cell inside the edge of the ice.
        for (let i = 3; i < route.length - 3; i++) {
          expect(game.isClosedWater(route[i])).toBe(false);
        }
      }
    }
    expect(found).toBeGreaterThan(40);
  });

  test("a year on, the routes are those of a game that begins that day", async () => {
    for (let k = 0; k < 48; k++) {
      turnTo(game, SUMMER + (k * SEASON_STEP) / 600);
      game.executeNextTick();
    }
    const fresh = await setupSeasons([], SUMMER + (47 * SEASON_STEP) / 600);
    for (const [from, to] of [
      [HELSINKI, AMSTERDAM],
      [
        [33, 69],
        [140, 35],
      ],
      [
        [-70, 42],
        [-1.4, 55],
      ],
      [
        [-22, 64],
        [18.5, 54.8],
      ],
    ] as [[number, number], [number, number]][]) {
      const a = coast(...from);
      const b = coast(...to);
      expect(PathFinding.Water(game).findPath(a, b)).toEqual(
        PathFinding.Water(fresh).findPath(a, b),
      );
    }
  });
});

test("the ice of the first day is laid as it comes on any other", () => {
  const chart = () =>
    new SeaChart(game.map() as GameMapImpl, game.miniMap() as GameMapImpl);
  for (const levels of [seasonAt(DEEP_WINTER * 600).ice, [-1, 90]] as const) {
    const [atOnce, later] = [chart(), chart()];
    const laid = atOnce.lay(levels as [number, number]);
    const changed = later.update(levels as [number, number], NOTHING_CLOSED);
    expect(laid.length).toBeGreaterThan(100);
    expect(new Set(laid)).toEqual(changed);
    expect(laid.length).toBe(changed.size);
    expect(atOnce.map.snapshot()).toEqual(later.map.snapshot());
    expect(atOnce.mini.snapshot()).toEqual(later.mini.snapshot());
    // And goes on the same.
    const next: [number, number] = [40, 40];
    expect(atOnce.update(next, NOTHING_CLOSED)).toEqual(
      later.update(next, NOTHING_CLOSED),
    );
    expect(atOnce.mini.snapshot()).toEqual(later.mini.snapshot());
  }
});

describe("the work of the day the ice moves", () => {
  /** The routes as a game that begins on these seas would work them out. */
  const plain = (graph: AbstractGraph) => ({
    nodes: graph.getAllNodes().map((n) => [n.tile, n.componentId]),
    edges: graph
      .getAllEdges()
      .map((e) => [e.nodeA, e.nodeB, e.cost, e.clusterX, e.clusterY]),
  });
  const afresh = () =>
    plain(new AbstractGraphBuilder(game.seaMiniMap()).build());
  /** The minutes of a tick at which the ice reaches further, then less. */
  const [FREEZE, THAW] = [11, 17].map((minute) => {
    const levels = (t: number) => seasonAt(t).ice.join();
    let t = minute * 600;
    while (levels(t) === levels(t - 1)) t++;
    return t / 600;
  });

  test.each([
    ["it freezes", FREEZE],
    ["it thaws", THAW],
  ])("is done over the ticks before it, for the same routes: %s", (_, day) => {
    turnTo(game, day - 9 / 600);
    executeTicks(game, 1);
    const before = afresh();
    expect(plain(game.miniWaterGraph()!)).toEqual(before);
    const adopt = vi.spyOn(ConnectedComponents.prototype, "adopt");
    const label = vi.spyOn(ConnectedComponents.prototype, "initialize");
    const connect = vi.spyOn(AbstractGraphBuilder.prototype, "connect");
    const parts: number[] = [];
    for (let k = 0; k < 9; k++) {
      connect.mockClear();
      executeTicks(game, 1);
      parts.push(connect.mock.calls.length);
    }
    // A part of the routes in each of the last three ticks before the day.
    expect(parts.join("")).toMatch(/^0+1110+$/);
    expect(adopt).toHaveBeenCalledTimes(1);
    // Ahead of the day, never on it.
    expect(label).toHaveBeenCalledTimes(1);
    vi.restoreAllMocks();
    const now = afresh();
    expect(now).not.toEqual(before);
    expect(plain(game.miniWaterGraph()!)).toEqual(now);
  });

  test("is done anew when a ship breaks the ice meanwhile", () => {
    turnTo(game, FREEZE - 5 / 600);
    executeTicks(game, 3);
    const hole = tileNear(game, ...HELSINKI, (t) => game.isSolidIce(t));
    game.breakIce(hole, 20, UnitType.AtomBomb);
    executeTicks(game, 4);
    expect(game.isClosedWater(hole)).toBe(false);
    const { nodes, edges } = plain(game.miniWaterGraph()!);
    const now = afresh();
    // Seas that joined keep their first number, so only which tiles are told.
    expect(nodes.map(([tile]) => tile)).toEqual(
      now.nodes.map(([tile]) => tile),
    );
    expect(edges).toEqual(now.edges);
  });

  test("other water closes three ticks after it was asked, saved or not", async () => {
    const strait = water(12.7, 55.9, 1);
    const cell = game
      .seaMiniMap()
      .ref(game.x(strait) >> 1, game.y(strait) >> 1);
    game.closeWater({ cold: new Set([cell]), dry: new Set() });
    executeTicks(game, 2);
    expect(game.isClosedWater(strait)).toBe(false);
    const again = await resumed(game);
    for (const mg of [game, again]) {
      executeTicks(mg, 2);
      expect(mg.isClosedWater(strait)).toBe(true);
      expect(mg.isSolidIce(strait)).toBe(true);
    }
    expect(plain(again.miniWaterGraph()!)).toEqual(
      plain(game.miniWaterGraph()!),
    );
    game.closeWater({ cold: new Set(), dry: new Set() });
    executeTicks(game, 4);
    expect(game.isClosedWater(strait)).toBe(false);
  });
});

describe("trade", () => {
  test("a frozen port sends nothing and is sent nothing", () => {
    const helsinki = port(me, HELSINKI);
    const amsterdam = port(them, AMSTERDAM);
    const from = (p: Unit) => new PortExecution(p);
    const trades = (p: Unit) => {
      const exec = from(p);
      exec.init(game, game.ticks());
      return exec.tradingPorts().length;
    };
    expect(trades(helsinki)).toBe(1);
    expect(trades(amsterdam)).toBe(1);
    turnTo(game, DEEP_WINTER);
    game.executeNextTick();
    expect(trades(helsinki)).toBe(0);
    expect(trades(amsterdam)).toBe(0);
  });

  function merchant(from: Unit, to: Unit): Unit {
    game.addExecution(new TradeShipExecution(from.owner(), from, to));
    executeTicks(game, 3);
    const ships = from.owner().units(UnitType.TradeShip);
    expect(ships.length).toBeGreaterThan(0);
    return ships[0];
  }

  test("its port freezes on the way: it sells in the nearest one still open", () => {
    const newcastle = port(me, NEWCASTLE);
    const helsinki = port(them, HELSINKI);
    const ship = merchant(newcastle, helsinki);
    executeTicks(game, 60);
    const amsterdam = port(them, AMSTERDAM);
    turnTo(game, DEEP_WINTER);
    until(() => ship.targetUnit() === amsterdam, 600);
    expect(game.isIcebound(ship.tile())).toBe(false);
    const gold = them.tradeGold();
    until(() => !ship.isActive(), 1500);
    expect(them.tradeGold()).toBeGreaterThan(gold);
  });

  test("no captain sails into a gulf that freezes before the ship is there", () => {
    const build = (p: Player, at: [number, number]) => {
      const tile = coast(...at);
      p.conquer(tile);
      return p.buildUnit(UnitType.Port, tile, {});
    };
    const amsterdam = build(me, AMSTERDAM);
    const petersburg = build(them, [29.5, 60]);
    const gdansk = build(them, [18.5, 54.8]);
    const way = PathFinding.Water(game).findPath(
      amsterdam.tile(),
      petersburg.tile(),
    )!;
    // The first minute of the autumn the gulf before Petersburg freezes.
    let freeze = AUTUMN;
    const frozen = () => {
      const season = seasonAt(Math.round(freeze * 600));
      return way.some((tile) => isIce(game.map(), tile, season));
    };
    while (!frozen()) freeze += 0.1;
    turnTo(game, freeze - 1);

    const ships = new Set<Unit>();
    const soldIn = new Map<Unit, Unit | undefined>();
    let caught = 0;
    for (let t = 0; t < 1200; t++) {
      if (t < 600 && t % 10 === 0) {
        game.addExecution(new TradeShipExecution(me, amsterdam, petersburg));
      }
      game.executeNextTick();
      for (const ship of me.units(UnitType.TradeShip)) {
        ships.add(ship);
        soldIn.set(ship, ship.targetUnit());
        if (game.isIcebound(ship.tile())) caught++;
      }
    }
    expect(caught).toBe(0);
    expect(ships.size).toBe(60);
    expect([...ships].every((ship) => !ship.isActive())).toBe(true);
    // The first ones are there in time, the last ones sell on the way.
    expect(new Set(soldIn.values())).toEqual(new Set([petersburg, gdansk]));
  });

  test("caught in the ice it waits, and goes on at the thaw", () => {
    const helsinki = port(me, HELSINKI);
    const amsterdam = port(them, AMSTERDAM);
    const ship = merchant(helsinki, amsterdam);
    executeTicks(game, 30);
    const here = ship.tile();
    turnTo(game, DEEP_WINTER);
    executeTicks(game, 3);
    expect(game.isIcebound(ship.tile())).toBe(true);
    const caught = ship.tile();
    executeTicks(game, 200);
    expect(ship.tile()).toBe(caught);
    expect(ship.isActive()).toBe(true);
    expect(caught).not.toBe(here);

    turnTo(game, 23);
    until(() => !ship.isActive(), 1500);
    expect(them.tradeGold()).toBeGreaterThan(0n);
  });

  test("the screen is told that it lies still, then that it sails again", () => {
    const helsinki = port(me, HELSINKI);
    const ship = merchant(helsinki, port(them, AMSTERDAM));
    executeTicks(game, 10);
    game.drainPackedMotionPlans();
    turnTo(game, DEEP_WINTER);
    executeTicks(game, 5);
    const plans = () =>
      unpackMotionPlans(game.drainPackedMotionPlans() ?? new Uint32Array())
        .filter((r) => r.kind === "grid")
        .filter((r) => r.unitId === ship.id());
    const still = plans();
    expect(still.length).toBe(1);
    expect(still[0].path).toHaveLength(1);
    expect(still[0].path[0]).toBe(ship.tile());
    turnTo(game, 23);
    executeTicks(game, 5);
    const last = plans();
    expect(last[last.length - 1].path.length).toBeGreaterThan(100);
  });
});

describe("landings", () => {
  test("a boat that finds the sea frozen goes home, whole", () => {
    const home = coast(18.5, 54.8);
    me.conquer(home);
    them.conquer(coast(...TALLINN));
    me.addTroops(10_000);
    game.addExecution(
      new TransportShipExecution(me, coast(...TALLINN), 1000, true),
    );
    executeTicks(game, 40);
    const [boat] = me.units(UnitType.TransportShip);
    expect(boat).toBeDefined();
    const before = me.troops() + boat.troops();
    turnTo(game, DEEP_WINTER);
    until(() => !boat.isActive(), 1200);
    expect(them.numTilesOwned()).toBe(1);
    expect(me.troops()).toBeGreaterThanOrEqual(before);
  });

  test("a boat waits for the thaw off a frozen home, not for a lost one", () => {
    // Its home is Helsinki, frozen in winter; the boat is off Newcastle.
    const home = coast(...HELSINKI);
    me.conquer(home);
    const inland = tileNear(
      game,
      25.5,
      61.5,
      (t) => game.isLand(t) && !game.isShore(t),
    );
    me.conquer(inland);
    them.conquer(coast(...NEWCASTLE));
    me.addTroops(10_000);
    game.addExecution(
      new TransportShipExecution(me, coast(...NEWCASTLE), 1000, true),
    );
    until(() => {
      const boat = me.units(UnitType.TransportShip)[0];
      return boat !== undefined && game.x(boat.tile()) < game.x(water(8, 57));
    }, 2000);
    const [boat] = me.units(UnitType.TransportShip);
    const exec = game
      .executions()
      .find((e) => e instanceof TransportShipExecution)!;
    turnTo(game, DEEP_WINTER);
    executeTicks(game, 2);
    boat.updateTransportShipState({ isRetreating: true });
    const here = boat.tile();
    executeTicks(game, 60);
    expect(boat.isActive()).toBe(true);
    expect(boat.tile()).toBe(here);

    // Helsinki falls: no coast of its own to wait for any more.
    them.conquer(home);
    executeTicks(game, 2);
    expect(boat.isActive()).toBe(false);
    expect(exec.isActive()).toBe(false);
  });

  test("a frozen coast can't be landed on", () => {
    me.conquer(coast(18.5, 54.8));
    const beach = coast(...TALLINN);
    them.conquer(beach);
    expect(me.canBuild(UnitType.TransportShip, beach)).not.toBe(false);
    turnTo(game, DEEP_WINTER);
    game.executeNextTick();
    expect(me.canBuild(UnitType.TransportShip, beach)).toBe(false);
  });
});

describe("warships", () => {
  function warship(p: Player, tile: TileRef): Unit {
    const w = p.buildUnit(UnitType.Warship, tile, { patrolTile: tile });
    game.addExecution(new WarshipExecution(w));
    return w;
  }

  test("leave before the ice, keep off its edge, and come back in spring", () => {
    turnTo(game, AUTUMN);
    const station = water(...HELSINKI);
    const ship = warship(me, station);
    executeTicks(game, 100);
    expect(game.manhattanDist(ship.tile(), station)).toBeLessThan(150);
    // Into the winter at the pace of the game.
    let caught = 0;
    for (let i = 0; i < (DEEP_WINTER - AUTUMN) * 600 - 100; i++) {
      game.executeNextTick();
      if (game.isIcebound(ship.tile())) caught++;
    }
    expect(caught).toBe(0);
    expect(game.isClosedWater(station)).toBe(true);
    expect(ship.warshipState().patrolTile).toBe(station);
    // It waits as near as the ice lets it.
    expect(game.manhattanDist(ship.tile(), station)).toBeLessThan(400);
    turnTo(game, 23);
    until(() => game.manhattanDist(ship.tile(), station) < 60, 1500);
  }, 30_000);

  test("caught by surprise, one still fires", () => {
    me.conquer(coast(...AMSTERDAM));
    them.conquer(coast(18.5, 54.8));
    declareWar(game, me, them);
    const ship = warship(me, water(...HELSINKI));
    executeTicks(game, 5);
    turnTo(game, DEEP_WINTER);
    executeTicks(game, 1);
    expect(game.isIcebound(ship.tile())).toBe(true);
    const enemy = warship(them, water(26, 59.9));
    const health = enemy.health();
    executeTicks(game, 80);
    expect(enemy.isActive() ? enemy.health() : 0).toBeLessThan(health);
  });

  test("sent across the ice, one goes as far as it can", () => {
    turnTo(game, DEEP_WINTER);
    game.executeNextTick();
    const ship = warship(me, water(4, 54.5));
    const target = water(...HELSINKI);
    executeTicks(game, 5);
    game.addExecution(new MoveWarshipExecution(me, [ship.id()], target));
    executeTicks(game, 2);
    expect(ship.warshipState().patrolTile).toBe(target);
    executeTicks(game, 1000);
    expect(game.isIcebound(ship.tile())).toBe(false);
    expect(game.manhattanDist(ship.tile(), target)).toBeLessThan(250);
  });
});

describe("what people are told", () => {
  test("once when the ice catches ships of theirs, once when it lets go", () => {
    me.conquer(coast(...AMSTERDAM));
    them.conquer(coast(18.5, 54.8));
    game.addExecution(new SeasonExecution());
    game.executeNextTick();
    for (const lon of [23.5, 25, 26]) {
      me.buildUnit(UnitType.Warship, water(lon, 59.7), {
        patrolTile: water(lon, 59.7),
      });
    }
    them.buildUnit(UnitType.Warship, water(4, 54), {
      patrolTile: water(4, 54),
    });
    const told: string[] = [];
    const play = (ticks: number) => {
      for (let i = 0; i < ticks; i++) {
        for (const e of game.executeNextTick()[GameUpdateType.DisplayEvent]) {
          told.push(`${e.playerID}: ${e.message} ${e.params?.count ?? ""}`);
        }
      }
    };
    play(30);
    expect(told).toEqual([]);
    turnTo(game, DEEP_WINTER);
    play(60);
    expect(told).toEqual([`${me.smallID()}: events_display.ships_icebound 3`]);
    turnTo(game, 23);
    play(60);
    expect(told.slice(1)).toEqual([
      `${me.smallID()}: events_display.ships_freed `,
    ]);
  });
});

describe("a saved game", () => {
  test("resumes with the ice where it was", async () => {
    turnTo(game, DEEP_WINTER);
    executeTicks(game, 2);
    const again = await resumed(game);
    for (let t = 0; t < game.width() * game.height(); t += 7) {
      if (game.isClosedWater(t) !== again.isClosedWater(t)) {
        expect.unreachable(`tile ${t}`);
      }
    }
    const a = coast(...AMSTERDAM);
    const b = coast(18.5, 54.8);
    const route = new WaterPathFinder(game).findPath(a, b);
    expect(route).not.toBeNull();
    expect(new WaterPathFinder(again).findPath(a, b)).toEqual(route);
  });

  test("one from before the seasons has none until its next tick", () => {
    const old = {
      v: 1,
      d: {
        waterGraphVersion: 0,
        waterGraphDirty: false,
        waterGraphLastRebuildTick: 0,
        pendingWaterTiles: new Uint32Array(),
        dirtyMiniTiles: new Uint32Array(),
        components: null,
      },
    };
    const s = readVersioned(WaterManagerSnapshot, old);
    expect(s.ice).toBeNull();
    expect(s.coldCells).toHaveLength(0);
    expect(s.brokenCells).toHaveLength(0);
  });
});
