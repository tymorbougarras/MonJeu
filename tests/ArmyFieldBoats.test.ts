import { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  PlayerInfo,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { GameUpdateType } from "@sovnation/engine-api/game/GameUpdates";
import { ArmyExecution } from "@sovnation/engine/execution/ArmyExecution";
import { ArmyFieldExecution } from "@sovnation/engine/execution/ArmyFieldExecution";
import { TransportShipExecution } from "@sovnation/engine/execution/TransportShipExecution";
import {
  ArmyField,
  armyField,
  LOCAL_RADIUS,
} from "@sovnation/engine/game/ArmyField";
import { Game, Player } from "@sovnation/engine/game/Game";
import { setup } from "./util/Setup";

/**
 * Living army and boats, on the world test map: a boat only carries the mass
 * standing on its coast. "me" holds a stretch of land around a shore tile
 * with its capital far inland; "enemy" holds a shore tile further along the
 * same sea.
 */
let game: Game;
let me: Player;
let enemy: Player;
let field: ArmyField;
let src: TileRef;
let dst: TileRef;

function run(ticks: number) {
  for (let i = 0; i < ticks; i++) game.executeNextTick();
}

function transports(p: Player) {
  return p.units(UnitType.TransportShip);
}

/** Land tiles within `radius` (BFS steps over land) of `start`, nearest first. */
function landAround(start: TileRef, radius: number): TileRef[] {
  const seen = new Map<TileRef, number>([[start, 0]]);
  const out: TileRef[] = [start];
  for (let i = 0; i < out.length; i++) {
    const t = out[i];
    const d = seen.get(t)!;
    if (d >= radius) continue;
    for (const n of game.neighbors(t)) {
      if (!game.isLand(n) || seen.has(n)) continue;
      seen.set(n, d + 1);
      out.push(n);
    }
  }
  return out;
}

/**
 * Land across open water from my boat coast, with no land way to mine
 * nearby: walk out over the sea until land comes again.
 */
function landBeyondTheSea(strict = true): TileRef | null {
  const sx = game.x(src);
  const sy = game.y(src);
  for (let a = 0; a < 64; a++) {
    const ang = (a / 64) * 2 * Math.PI;
    let water = 0;
    for (let r = 1; r < 400; r++) {
      const x = Math.round(sx + r * Math.cos(ang));
      const y = Math.round(sy + r * Math.sin(ang));
      if (!game.isValidCoord(x, y)) break;
      const t = game.ref(x, y);
      if (!game.isLand(t)) {
        water++;
        continue;
      }
      if (
        water >= 25 &&
        game.isShore(t) &&
        (strict
          ? game.owner(t) !== me &&
            !landAround(t, 60).some((l) => game.owner(l) === me)
          : // Another landmass than my coast's.
            !landAround(t, 150).includes(src))
      ) {
        return t;
      }
      if (water > 0) break;
    }
  }
  return null;
}

beforeAll(async () => {
  game = await setup("world", { infiniteGold: true, instantBuild: true }, [
    new PlayerInfo("me", PlayerType.Human, null, "me_id"),
    new PlayerInfo("enemy", PlayerType.Human, null, "enemy_id"),
  ]);
  me = game.player("me_id");
  enemy = game.player("enemy_id");
  // A shore with a big hinterland: my land is everything within 70 steps.
  let mine: TileRef[] = [];
  outer: for (let y = 250; y < 750; y += 9) {
    for (let x = 0; x < game.width(); x += 9) {
      const t = game.ref(x, y);
      if (!game.isLand(t) || !game.isOceanShore(t)) continue;
      const land = landAround(t, 70);
      if (land.length < 6000) continue;
      // An enemy shore tile along the same sea, outside my land.
      const inMine = new Set(land);
      for (let dy = -120; dy <= 120; dy += 3) {
        for (let dx = -120; dx <= 120; dx += 3) {
          if (!game.isValidCoord(x + dx, y + dy)) continue;
          const e = game.ref(x + dx, y + dy);
          if (!game.isLand(e) || !game.isOceanShore(e) || inMine.has(e))
            continue;
          if (game.manhattanDist(e, t) < 60) continue;
          for (const l of land) me.conquer(l);
          enemy.conquer(e);
          const s = me.canBuild(UnitType.TransportShip, e);
          if (s === false) {
            for (const l of land) me.relinquish(l);
            enemy.relinquish(e);
            continue;
          }
          src = s;
          dst = e;
          mine = land;
          break outer;
        }
      }
    }
  }
  expect(mine.length).toBeGreaterThan(0);
  // The capital: my tile farthest from the boat's coast.
  let far = mine[0];
  for (const l of mine) {
    if (game.manhattanDist(l, src) > game.manhattanDist(far, src)) far = l;
  }
  me.setSpawnTile(far);
  enemy.setSpawnTile(dst);
  me.addTroops(100_000);
  game.addExecution(new ArmyFieldExecution());
  run(20);
  field = armyField(game)!;
});

describe("living army boats", () => {
  test("a player's boat: the troops walk to the coast first, then sail", () => {
    const f = field.field(me);
    const total = f.total();
    // Everybody far inland, at the capital.
    f.rest.clear();
    f.rest.set(field.cellOf(me.spawnTile()!), total);
    expect(field.restNear(me, src, LOCAL_RADIUS)).toBeLessThan(1);
    const before = transports(me).length;
    game.addExecution(new TransportShipExecution(me, dst, 20_000));
    const said = [1, 2].flatMap(() =>
      (game.executeNextTick()[GameUpdateType.DisplayEvent] ?? []).map(
        (e) => e.message,
      ),
    );
    // The order was heard, though no boat shows yet.
    expect(said).toContain("events_display.boat_troops_marching");
    // No boat full of troops out of nowhere: a column sets off for the coast.
    expect(transports(me)).toHaveLength(before);
    const march = f.orders.filter((o) => o.embark >= 0);
    expect(march).toHaveLength(1);
    let carried = 0;
    for (const v of march[0].carried.values()) carried += v;
    expect(carried).toBeCloseTo(20_000, 0);
    // Once all on the coast, they board and sail.
    let boats = transports(me);
    for (let t = 0; t < 3000 && boats.length === before; t++) {
      run(1);
      boats = transports(me);
    }
    expect(boats).toHaveLength(before + 1);
    expect(boats[boats.length - 1].troops()).toBeGreaterThan(19_000);
    expect(f.orders.filter((o) => o.embark >= 0)).toHaveLength(0);
    run(5);
    expect(f.total()).toBeCloseTo(me.troops(), 0);
  });

  test("troops already on that coast board at once", () => {
    const f = field.field(me);
    const total = f.total();
    f.rest.clear();
    f.rest.set(field.cellOf(src), total);
    const before = new Set(transports(me));
    game.addExecution(new TransportShipExecution(me, dst, 20_000));
    run(2);
    const boats = transports(me).filter((b) => !before.has(b));
    expect(boats).toHaveLength(1);
    expect(boats[0].troops()).toBe(20_000);
    expect(f.orders.filter((o) => o.embark >= 0)).toHaveLength(0);
  });

  test("G on land beyond the sea: the army walks to the coast, then sails there", () => {
    const beyond = landBeyondTheSea();
    expect(beyond).not.toBeNull();
    const f = field.field(me);
    const total = f.total();
    f.orders = [];
    f.rest.clear();
    f.rest.set(field.cellOf(me.spawnTile()!), total);
    const boatsBefore = transports(me).length;
    game.addExecution(new ArmyExecution(me, beyond!, 30_000));
    run(1);
    expect(f.orders).toHaveLength(1);
    expect(f.orders[0].embark).toBe(beyond);
    // No boat yet: the army first marches to the coast.
    expect(transports(me).length).toBe(boatsBefore);
    let sailed = false;
    for (let i = 0; i < 600 && !sailed; i++) {
      run(5);
      sailed = transports(me).length > boatsBefore;
    }
    expect(sailed).toBe(true);
    const boat = transports(me)[transports(me).length - 1];
    expect(boat.troops()).toBeGreaterThan(25_000);
    expect(f.orders.filter((o) => o.embark >= 0)).toHaveLength(0);
    run(5);
    expect(f.total()).toBeCloseTo(me.troops(), 0);
  });

  test("once the army stands on the coast, the boat carries it", () => {
    game.addExecution(new ArmyExecution(me, src, 60_000));
    run(1);
    const { orders } = field.field(me);
    const walk = orders[orders.length - 1];
    for (let i = 0; i < 300 && field.field(me).orders.includes(walk); i++) {
      run(5);
    }
    const onCoast = field.restNear(me, src, LOCAL_RADIUS);
    expect(onCoast).toBeGreaterThan(10_000);
    const sailing = transports(me).length;
    game.addExecution(new TransportShipExecution(me, dst, 20_000));
    run(2);
    const boats = transports(me);
    expect(boats).toHaveLength(sailing + 1);
    const boat = boats[boats.length - 1];
    expect(boat.troops()).toBeGreaterThan(0);
    expect(boat.troops()).toBeLessThanOrEqual(20_000);
    // The field and the pool still agree.
    run(5);
    expect(field.field(me).total()).toBeCloseTo(me.troops(), 0);
  });

  // Last: it gives me land beyond the sea.
  test("G held, dragged onto my own land across the sea and let go: that part sails there", () => {
    // (An earlier test may have landed there already.)
    // The earlier tests' boats land first (at most boatMaxNumber at sea).
    for (let i = 0; i < 600 && transports(me).length > 0; i++) run(5);
    expect(transports(me)).toHaveLength(0);
    const beyond = landBeyondTheSea(false)!;
    expect(beyond).not.toBeNull();
    for (const t of landAround(beyond, 8)) me.conquer(t);
    run(10);
    const f = field.field(me);
    const total = f.total();
    f.orders = [];
    f.rest.clear();
    f.rest.set(field.cellOf(me.spawnTile()!), total);
    const boatsBefore = transports(me).length;
    // Grabbed at the capital, dragged over the sea, let go on my far land.
    game.addExecution(new ArmyExecution(me, me.spawnTile()!, 0, "grab"));
    // Long enough for the whole army.
    run(125);
    game.addExecution(new ArmyExecution(me, beyond, 0, "aim"));
    run(5);
    const held = f.orders.filter((o) => o.embark >= 0);
    expect(held).toHaveLength(1);
    expect(held[0]).toBe(field.pull.held(f));
    // They gather on the coast, and wait for G to be let go.
    run(100);
    expect(transports(me).length).toBe(boatsBefore);
    game.addExecution(new ArmyExecution(me, beyond, 0, "drop"));
    let sailed = false;
    for (let i = 0; i < 600 && !sailed; i++) {
      run(5);
      sailed = transports(me).length > boatsBefore;
    }
    expect(sailed).toBe(true);
    const boat = transports(me)[transports(me).length - 1];
    expect(boat.troops()).toBeGreaterThan(total * 0.9);
    // A transfer, not a landing: they all arrive, and stay there.
    const sent = boat.troops();
    for (let i = 0; i < 600 && transports(me).length > 0; i++) run(5);
    expect(transports(me)).toHaveLength(0);
    run(200);
    expect(field.restNear(me, beyond, 4)).toBeGreaterThan(sent * 0.95);
  });
});
