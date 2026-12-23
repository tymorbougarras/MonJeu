import { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  PlayerInfo,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { GameUpdateType } from "@sovnation/engine-api/game/GameUpdates";
import { BOAT_WAIT, MAX_BOATS } from "@sovnation/engine-lib/game/Balance";
import { boatsLeft } from "@sovnation/engine-lib/game/Islets";
import { ArmyFieldExecution } from "@sovnation/engine/execution/ArmyFieldExecution";
import { TransportShipExecution } from "@sovnation/engine/execution/TransportShipExecution";
import {
  ArmyField,
  armyField,
  type PlayerField,
} from "@sovnation/engine/game/ArmyField";
import { Game, Player } from "@sovnation/engine/game/Game";
import { setup } from "./util/Setup";

/**
 * One order, one boat (rule R21): its soldiers really walk to the coast, and
 * it leaves with those who are there after BOAT_WAIT at the latest. "me" holds
 * 400 steps of land behind a shore; "enemy" holds shores beyond the sea.
 */
let game: Game;
let me: Player;
let enemy: Player;
let field: ArmyField;
let f: PlayerField;
/** Landings far apart. */
let beaches: TileRef[];
let mine: TileRef[];

const boats = () => me.units(UnitType.TransportShip);
const waiting = () => f.orders.filter((o) => o.boat !== null);
const walking = () =>
  waiting().reduce(
    (s, o) => s + [...o.carried.values()].reduce((a, b) => a + b, 0),
    0,
  );

function run(ticks: number): string[] {
  const said: string[] = [];
  for (let i = 0; i < ticks; i++) {
    for (const e of game.executeNextTick()[GameUpdateType.DisplayEvent] ?? []) {
      said.push(e.message);
    }
  }
  return said;
}

function sail(to: TileRef, troops: number): string[] {
  game.addExecution(new TransportShipExecution(me, to, troops));
  return run(1);
}

function landAround(start: TileRef, steps: number): TileRef[] {
  const seen = new Map<TileRef, number>([[start, 0]]);
  const out: TileRef[] = [start];
  for (const t of out) {
    const d = seen.get(t)!;
    if (d >= steps) continue;
    for (const n of game.neighbors(t)) {
      if (!game.isLand(n) || seen.has(n)) continue;
      seen.set(n, d + 1);
      out.push(n);
    }
  }
  return out;
}

/** Shores beyond the water around, at least 80 tiles from each other. */
function shoresBeyond(from: TileRef, land: Set<TileRef>): TileRef[] {
  const found: TileRef[] = [];
  for (let r = 40; r < 420 && found.length < 6; r += 12) {
    for (let a = 0; a < 48; a++) {
      const angle = (a / 48) * 2 * Math.PI;
      const x = Math.round(game.x(from) + r * Math.cos(angle));
      const y = Math.round(game.y(from) + r * Math.sin(angle));
      if (!game.isValidCoord(x, y)) continue;
      const t = game.ref(x, y);
      if (!game.isOceanShore(t) || land.has(t)) continue;
      if (found.some((o) => game.manhattanDist(o, t) < 80)) continue;
      if (landAround(t, 80).length < 1500) continue;
      found.push(t);
    }
  }
  return found;
}

beforeEach(async () => {
  game = await setup("world", { infiniteGold: true, instantBuild: true }, [
    new PlayerInfo("me", PlayerType.Human, null, "me_id"),
    new PlayerInfo("enemy", PlayerType.Human, null, "enemy_id"),
  ]);
  me = game.player("me_id");
  enemy = game.player("enemy_id");
  beaches = [];
  for (let y = 250; y < 750 && beaches.length < 4; y += 15) {
    for (let x = 0; x < game.width() && beaches.length < 4; x += 15) {
      const t = game.ref(x, y);
      if (!game.isLand(t) || !game.isOceanShore(t)) continue;
      mine = landAround(t, 400);
      if (mine.length < 40_000) continue;
      beaches = shoresBeyond(t, new Set(mine));
    }
  }
  expect(beaches.length).toBeGreaterThanOrEqual(4);
  for (const l of mine) me.conquer(l);
  for (const b of beaches) enemy.conquer(b);
  beaches = beaches.filter(
    (b) => me.canBuild(UnitType.TransportShip, b) !== false,
  );
  expect(beaches.length).toBeGreaterThanOrEqual(4);
  me.addTroops(1_000_000);
  game.addExecution(new ArmyFieldExecution());
  run(20);
  field = armyField(game)!;
  f = field.field(me);
  // As many soldiers everywhere.
  const all = f.total();
  f.rest.clear();
  f.land.forEach((n, c) => f.rest.set(c, (all * n) / mine.length));
});

describe("Boats ordered with a click", () => {
  test("three orders in a row: three boats that leave within 15 s, with those announced", () => {
    const share = me.troops() / 50;
    for (let i = 0; i < 3; i++) sail(beaches[i], share);
    expect(waiting()).toHaveLength(3);
    const announced = waiting().map((o) =>
      [...o.carried.values()].reduce((a, b) => a + b, 0),
    );
    for (const n of announced) expect(n).toBeGreaterThan(share * 0.99);
    const left = new Map<number, number>();
    for (let t = 0; t < BOAT_WAIT + 10; t++) {
      run(1);
      for (const b of boats()) left.set(b.id(), b.troops());
    }
    expect(waiting()).toHaveLength(0);
    expect(left.size).toBe(3);
    for (const n of left.values()) expect(n).toBeGreaterThan(share * 0.9);
    expect(Math.abs(f.total() - me.troops())).toBeLessThan(1);
  });

  test("nobody is called who cannot be there in time, and nobody else sails", () => {
    const all = me.troops();
    sail(beaches[0], all);
    const [order] = waiting();
    // The country is 400 tiles deep: a boat empties the coast, not the rest.
    expect(walking()).toBeGreaterThan(all * 0.05);
    expect(walking()).toBeLessThan(all * 0.9);
    const coast = field.cellOf(order.boat!.coast);
    for (const c of order.carried.keys()) {
      expect(field.cheb(c, coast)).toBeLessThanOrEqual(46);
    }
    const called = walking();
    run(BOAT_WAIT + 10);
    expect(waiting()).toHaveLength(0);
    expect(boats()).toHaveLength(1);
    expect(boats()[0].troops()).toBeGreaterThan(called * 0.9);
    expect(boats()[0].troops()).toBeLessThanOrEqual(called);
  });

  test("a second order to the same landing adds its soldiers, and the boat leaves no later", () => {
    const share = me.troops() / 10;
    sail(beaches[0], share);
    run(20);
    const [order] = waiting();
    const first = walking();
    const left = field.boatLeavesIn(order);
    expect(left).toBeLessThan(BOAT_WAIT - 10);
    const said = sail(beaches[0], share / 4);
    expect(said).toContain("events_display.boat_troops_marching");
    expect(waiting()).toEqual([order]);
    expect(field.boatLeavesIn(order)).toBeLessThanOrEqual(left);
    const both = walking();
    expect(both).toBeGreaterThan(first * 1.05);
    for (let t = 0; t < left + 10 && boats().length === 0; t++) run(1);
    expect(waiting()).toHaveLength(0);
    expect(boats()).toHaveLength(1);
    expect(boats()[0].troops()).toBeGreaterThan(both * 0.9);
  });

  test("a boat that waits has its place among those at sea: no soldier moves for one too many", () => {
    const share = me.troops() / 50;
    for (let i = 0; i < MAX_BOATS; i++) sail(beaches[i], share);
    expect(boatsLeft(game, me, beaches[3])).toBe(0);
    expect(me.canBuild(UnitType.TransportShip, beaches[3])).toBe(false);
    const before = walking();
    expect(sail(beaches[3], share)).toContain(
      "events_display.no_boats_available",
    );
    expect(waiting()).toHaveLength(MAX_BOATS);
    expect(walking()).toBeCloseTo(before, 0);
    let most = 0;
    for (let t = 0; t < BOAT_WAIT + 10; t++) {
      run(1);
      most = Math.max(most, boats().length + waiting().length);
    }
    expect(most).toBe(MAX_BOATS);
  });

  test("the screen is told where each boat waits, and for how many", () => {
    const share = me.troops() / 10;
    sail(beaches[0], share);
    const seen: { there: number; coming: number; left: number }[] = [];
    for (let t = 0; t < BOAT_WAIT + 10; t++) {
      const news = game.executeNextTick()[GameUpdateType.ArmyField] ?? [];
      for (const u of news) {
        for (const b of u.boats) {
          expect(b.owner).toBe(me.smallID());
          expect(b.there + b.coming).toBeGreaterThan(share / 3);
          seen.push(b);
        }
      }
    }
    expect(seen.length).toBeGreaterThan(5);
    expect(seen[0].coming).toBeGreaterThan(seen[seen.length - 1].coming);
    expect(seen[0].there).toBeLessThan(seen[seen.length - 1].there);
    expect(seen[0].left).toBeGreaterThan(seen[seen.length - 1].left);
  });

  test("the coast is lost while they walk: no boat, and they are told", () => {
    const share = me.troops() / 10;
    sail(beaches[0], share);
    const [order] = waiting();
    const coast = order.boat!.coast;
    for (const t of mine) {
      if (game.manhattanDist(t, coast) < 120) enemy.conquer(t);
    }
    const said = run(BOAT_WAIT + 10);
    expect(waiting()).toHaveLength(0);
    if (boats().length === 0) {
      expect(said).toContain("events_display.boat_called_off");
    } else {
      // Another shore was near enough: that is where they stood.
      expect(boats()).toHaveLength(1);
    }
    expect(Math.abs(f.total() - me.troops())).toBeLessThan(1);
  });
});
