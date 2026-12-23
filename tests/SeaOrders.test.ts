import { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  PlayerInfo,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { ShipHull } from "@sovnation/engine-api/game/GameUpdates";
import { sailingTicks, seaPace } from "@sovnation/engine-lib/game/SeaPace";
import { AircraftCarrierExecution } from "@sovnation/engine/execution/air/AircraftCarrierExecution";
import { MoveWarshipExecution } from "@sovnation/engine/execution/MoveWarshipExecution";
import { SubmarineExecution } from "@sovnation/engine/execution/SubmarineExecution";
import { WarshipExecution } from "@sovnation/engine/execution/WarshipExecution";
import { Game, Player, Unit } from "@sovnation/engine/game/Game";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { setup } from "./util/Setup";
import { roundTrip } from "./util/Snapshot";
import { declareWar, executeTicks } from "./util/utils";

/**
 * SovNation: a ship told to go somewhere goes there, whatever it was doing,
 * and fast: three times its fighting pace alone, twice in company.
 */
let game: Game;
let me: Player;
let them: Player;

/** Open ocean: water for 110 tiles around it. */
const CX = 720;
const CY = 340;
const at = (dx: number, dy = 0): TileRef => game.ref(CX + dx, CY + dy);

beforeEach(async () => {
  game = await setup("world", { infiniteGold: true, instantBuild: true }, [
    new PlayerInfo("me", PlayerType.Human, null, "me_id"),
    new PlayerInfo("them", PlayerType.Human, null, "them_id"),
  ]);
  me = game.player("me_id");
  them = game.player("them_id");
  let k = 0;
  for (let i = 0; i < game.width() * game.height() && k < 40; i += 997) {
    if (game.isLand(i) && !game.hasOwner(i)) [me, them][k++ % 2].conquer(i);
  }
  declareWar(game, me, them);
});

type Sailor = UnitType.Warship | UnitType.AircraftCarrier | UnitType.Submarine;

function ship(p: Player, tile: TileRef, type: Sailor = UnitType.Warship): Unit {
  const u = p.buildUnit(type, tile, { patrolTile: tile });
  game.addExecution(
    type === UnitType.Warship
      ? new WarshipExecution(u)
      : type === UnitType.Submarine
        ? new SubmarineExecution(u)
        : new AircraftCarrierExecution(u),
  );
  return u;
}

function send(ships: Unit[], to: TileRef) {
  game.addExecution(
    new MoveWarshipExecution(
      me,
      ships.map((s) => s.id()),
      to,
    ),
  );
}

const near = (u: Unit, tile: TileRef, d = 12) =>
  game.euclideanDistSquared(u.tile(), tile) <= d * d;

function runUntil(max: number, done: () => boolean): number {
  for (let t = 0; t < max; t++) {
    if (done()) return t;
    game.executeNextTick();
  }
  return max;
}

const seen = new WeakMap<Unit, ShipHull>();
/** How far its hull went since the last call. */
function speedOf(ship: Unit): number {
  const at = { x: game.x(ship.tile()), y: game.y(ship.tile()), heading: 0 };
  const hull = ship.toUpdate().hull ?? at;
  const { x, y } = seen.get(ship) ?? hull;
  seen.set(ship, hull);
  return Math.hypot(hull.x - x, hull.y - y);
}

describe("how fast they go", () => {
  test.each([
    [UnitType.Warship, 100],
    [UnitType.Submarine, 100],
    [UnitType.AircraftCarrier, 140],
  ] as const)("a %s alone crosses 200 tiles in time", (type, most) => {
    const w = ship(me, at(-100), type);
    executeTicks(game, 2);
    send([w], at(100));
    const ticks = runUntil(400, () => near(w, at(100)));
    expect(ticks).toBeLessThan(most);
    // What the order on the map says, give or take a second or so.
    expect(Math.abs(ticks - sailingTicks([type], 200))).toBeLessThan(16);
  });

  test("it gathers way, then slows down before its spot", () => {
    const w = ship(me, at(-100));
    executeTicks(game, 2);
    send([w], at(100));
    const legs: number[] = [];
    speedOf(w);
    runUntil(200, () => {
      legs.push(speedOf(w));
      return near(w, at(100), 2);
    });
    const top = Math.max(...legs);
    const pace = seaPace(UnitType.Warship).alone / 2;
    expect(top).toBeGreaterThan(pace * 0.95);
    // Its hull catches up with its pilot now and then.
    expect(top).toBeLessThan(pace * 1.4);
    expect(legs.slice(0, 6).every((l) => l < top / 2)).toBe(true);
    expect(legs.slice(-3).every((l) => l <= 1)).toBe(true);
    // Never a jerk.
    for (let i = 1; i < legs.length; i++) {
      expect(Math.abs(legs[i] - legs[i - 1])).toBeLessThan(0.8);
    }
  });

  test("ships that sail together keep to the pace of the slowest", () => {
    const w = [0, 1, 2].map((i) => ship(me, at(-100, i * 6)));
    const c = ship(me, at(-100, 24), UnitType.AircraftCarrier);
    executeTicks(game, 2);
    send([...w, c], at(100));
    runUntil(400, () => near(c, at(70), 30));
    // The escorts in front of the carrier, none left behind or gone ahead.
    for (let i = 0; i < 20; i++) {
      game.executeNextTick();
      for (const u of w) {
        const ahead = game.x(u.tile()) - game.x(c.tile());
        expect(ahead).toBeGreaterThan(0);
        expect(ahead).toBeLessThan(60);
      }
    }
  });

  test("on patrol, it keeps its fighting pace", () => {
    const w = ship(me, at(0));
    speedOf(w);
    let most = 0;
    for (let i = 0; i < 400; i++) {
      game.executeNextTick();
      most = Math.max(most, speedOf(w));
    }
    expect(most).toBeGreaterThan(0.5);
    expect(most).toBeLessThan(1.5);
  });

  test("its pace is part of a saved game", async () => {
    const w = ship(me, at(-100));
    ship(me, at(-100, 20), UnitType.AircraftCarrier);
    ship(me, at(-100, 40), UnitType.Submarine);
    executeTicks(game, 2);
    for (const u of me.units()) send([u], at(100, game.y(u.tile()) - CY));
    executeTicks(game, 25);
    const { bytes, again, restored } = await roundTrip(game, "world");
    expect(again).toEqual(bytes);
    executeTicks(game, 25);
    executeTicks(restored, 25);
    const copy = restored
      .player("me_id")
      .units(UnitType.Warship)
      .find((u) => u.id() === w.id())!;
    expect(copy.tile()).toBe(w.tile());
  });
});

describe("a person's order comes first", () => {
  test("before the boat it escorts", () => {
    const w = ship(me, at(0));
    const boat = me.buildUnit(UnitType.TransportShip, at(8, 0), {
      troops: 100,
    });
    executeTicks(game, 30);
    send([w], at(-90, 40));
    runUntil(150, () => near(w, at(-90, 40)));
    expect(boat.isActive()).toBe(true);
    expect(near(w, at(-90, 40))).toBe(true);
  });

  test("before its fight, firing on its way", () => {
    const w = ship(me, at(0));
    const foe = ship(them, at(50));
    executeTicks(game, 12);
    expect(w.targetUnit()).toBe(foe);
    const hull = foe.health();
    send([w], at(-60));
    const ticks = runUntil(120, () => near(w, at(-60)));
    expect(ticks).toBeLessThan(60);
    executeTicks(game, 40);
    expect(foe.health()).toBeLessThan(hull);
  });

  test("before the merchants it passes", () => {
    const land = (p: Player) => [...p.tiles()][0];
    me.buildUnit(UnitType.Port, game.ref(CX - 200, CY), {});
    const theirs = them.buildUnit(UnitType.Port, land(them), {});
    const w = ship(me, at(-90));
    executeTicks(game, 2);
    send([w], at(90));
    executeTicks(game, 2);
    const prey = [-20, 20, 60].map((x) =>
      them.buildUnit(UnitType.TradeShip, at(x, 60), {
        targetUnit: theirs,
        lastSetSafeFromPirates: -1000,
      }),
    );
    expect(runUntil(200, () => near(w, at(90)))).toBeLessThan(100);
    // There, it hunts again.
    runUntil(200, () => prey.some((u) => u.owner() === me));
    expect(prey.some((u) => u.owner() === me)).toBe(true);
  });

  test("sent back to the very post it fled from, it goes", () => {
    me.buildUnit(UnitType.Port, game.ref(CX - 200, CY), {});
    const w = ship(me, at(0));
    executeTicks(game, 60);
    w.modifyHealth(-400);
    executeTicks(game, 5);
    expect(w.warshipState().state).toBe("retreating");
    send([w], at(0));
    executeTicks(game, 3);
    expect(w.warshipState().state).toBe("patrolling");
    expect(runUntil(60, () => near(w, at(0), 15))).toBeLessThan(60);
  });

  test("too hurt to go on, it says so, mends, and goes on", () => {
    me.buildUnit(UnitType.Port, game.ref(CX - 200, CY), {});
    const w = ship(me, at(-100));
    const said = vi.spyOn(game, "displayMessage");
    executeTicks(game, 2);
    send([w], at(100));
    executeTicks(game, 52);
    // Hit on its way: it would be sunk before it gets there.
    w.modifyHealth(200 - w.health(), them);
    executeTicks(game, 2);
    expect(w.warshipState().state).toBe("retreating");
    expect(
      said.mock.calls.filter(
        ([key]) => key === "events_display.warship_repairs_first",
      ),
    ).toHaveLength(1);
    runUntil(3000, () => near(w, at(100)));
    expect(near(w, at(100))).toBe(true);
    expect(w.health()).toBeGreaterThan(900);
  });
});

describe("at its post", () => {
  test("a fleet lies still, each ship clear of the others", () => {
    // One ship lies there already.
    const first = ship(me, at(4, 2));
    send([first], at(0));
    executeTicks(game, 60);
    const fleet = Array.from({ length: 13 }, (_, i) =>
      ship(me, at(-60, (i - 6) * 9)),
    );
    executeTicks(game, 2);
    send(fleet, at(0));
    executeTicks(game, 300);
    const all = [first, ...fleet];
    const lying = all.map((w) => w.tile());
    let closest = Infinity;
    for (let i = 0; i < 300; i++) {
      game.executeNextTick();
      for (const a of all) {
        for (const b of all) {
          if (a.id() >= b.id()) continue;
          closest = Math.min(
            closest,
            game.euclideanDistSquared(a.tile(), b.tile()),
          );
        }
      }
    }
    all.forEach((w, i) => {
      expect(game.manhattanDist(w.tile(), lying[i])).toBeLessThanOrEqual(3);
    });
    expect(all.every((w) => near(w, at(0), 60))).toBe(true);
    expect(Math.sqrt(closest)).toBeGreaterThan(6);
  });

  test("it comes back to it after a fight", () => {
    const w = ship(me, at(-60));
    executeTicks(game, 2);
    send([w], at(0));
    executeTicks(game, 80);
    const post = w.tile();
    const foe = ship(them, at(100));
    foe.modifyHealth(-900);
    expect(runUntil(300, () => !foe.isActive())).toBeLessThan(300);
    runUntil(400, () => w.tile() === post);
    expect(w.tile()).toBe(post);
    expect(w.isActive()).toBe(true);
  });
});

describe("sent away in the middle of a fight", () => {
  const range = () => game.config().warshipTargettingRange();
  const fight = () => {
    const w = ship(me, at(0));
    const foe = ship(them, at(50));
    runUntil(200, () => w.health() < 850);
    expect(w.isActive() && foe.isActive()).toBe(true);
    return { w, foe };
  };

  test.each([60, 100])("%i tiles away, it gets out of reach", (d) => {
    const { w } = fight();
    send([w], at(-d));
    executeTicks(game, 150);
    const guns = them.units(UnitType.Warship)[0];
    expect(w.isActive()).toBe(true);
    for (let i = 0; i < 300; i++) {
      game.executeNextTick();
      // It does not go back for more by itself, unless it is the stronger.
      if (guns.health() < w.health()) break;
      expect(game.manhattanDist(w.tile(), guns.tile())).toBeGreaterThan(
        range() * 0.8,
      );
    }
    expect(w.isActive()).toBe(true);
  });

  test("it finishes an enemy that is nearly sunk", () => {
    const { w, foe } = fight();
    foe.modifyHealth(150 - foe.health());
    send([w], at(-30));
    expect(runUntil(200, () => !foe.isActive())).toBeLessThan(200);
    expect(w.isActive()).toBe(true);
  });

  test("sent at the enemy, it fights on", () => {
    const { w, foe } = fight();
    send([w], foe.tile());
    executeTicks(game, 40);
    expect(near(w, foe.tile(), 60)).toBe(true);
  });

  test("it is part of a saved game", async () => {
    const { w } = fight();
    send([w], at(-60));
    executeTicks(game, 40);
    const { bytes, again, restored } = await roundTrip(game, "world");
    expect(again).toEqual(bytes);
    executeTicks(game, 60);
    executeTicks(restored, 60);
    const copy = restored.player("me_id").units(UnitType.Warship)[0];
    expect(copy.tile()).toBe(w.tile());
  });
});

describe("badly hurt", () => {
  test("left alone, it goes where it is sent first, then to mend", () => {
    me.buildUnit(UnitType.Port, game.ref(CX - 200, CY), {});
    const w = ship(me, at(-50));
    const said = vi.spyOn(game, "displayMessage");
    const told = () =>
      said.mock.calls.filter(
        ([key]) => key === "events_display.warship_goes_to_mend",
      ).length;
    w.modifyHealth(280 - w.health());
    send([w], at(50));
    expect(runUntil(100, () => near(w, at(50)))).toBeLessThan(100);
    expect(told()).toBe(0);
    runUntil(200, () => w.warshipState().state === "retreating");
    expect(told()).toBe(1);
    // And back to its post.
    runUntil(2000, () => w.health() > 900 && near(w, at(50)));
    expect(near(w, at(50))).toBe(true);
  });
});

describe("repairs at sea", () => {
  test("left alone far from any port, a ship mends by itself", () => {
    const w = ship(me, at(0));
    executeTicks(game, 2);
    w.modifyHealth(-500, them);
    executeTicks(game, 90);
    // Still hot from the fight.
    expect(w.health()).toBe(500);
    executeTicks(game, 800);
    expect(w.health()).toBeGreaterThan(740);
  });
});
