import { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  PlayerInfo,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { sailingTicks, seaPace } from "@sovnation/engine-lib/game/SeaPace";
import { AircraftCarrierExecution } from "@sovnation/engine/execution/air/AircraftCarrierExecution";
import { MoveWarshipExecution } from "@sovnation/engine/execution/MoveWarshipExecution";
import { SubmarineExecution } from "@sovnation/engine/execution/SubmarineExecution";
import { WarshipExecution } from "@sovnation/engine/execution/WarshipExecution";
import { Game, Player, Unit } from "@sovnation/engine/game/Game";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { setup } from "./util/Setup";
import { roundTrip } from "./util/Snapshot";
import { executeTicks } from "./util/utils";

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

describe("how fast they go", () => {
  test.each([
    [UnitType.Warship, 95],
    [UnitType.Submarine, 95],
    [UnitType.AircraftCarrier, 135],
  ] as const)("a %s alone crosses 200 tiles in time", (type, most) => {
    const w = ship(me, at(-100), type);
    executeTicks(game, 2);
    send([w], at(100));
    const ticks = runUntil(400, () => near(w, at(100)));
    expect(ticks).toBeLessThan(most);
    // What the order on the map says, give or take a second.
    expect(Math.abs(ticks - sailingTicks([type], 200))).toBeLessThan(12);
  });

  test("it gathers way, then slows down before its spot", () => {
    const w = ship(me, at(-100));
    executeTicks(game, 2);
    send([w], at(100));
    const legs: number[] = [];
    let last = w.tile();
    runUntil(200, () => {
      legs.push(game.manhattanDist(last, w.tile()));
      last = w.tile();
      return near(w, at(100), 2);
    });
    const top = Math.max(...legs);
    expect(top * 2).toBe(seaPace(UnitType.Warship).alone);
    expect(legs.slice(0, 6).every((l) => l < top)).toBe(true);
    expect(legs.slice(-3).every((l) => l <= 1)).toBe(true);
  });

  test("ships that sail together keep to the pace of the slowest", () => {
    const w = [0, 1, 2].map((i) => ship(me, at(-100, i * 6)));
    const c = ship(me, at(-100, 24), UnitType.AircraftCarrier);
    executeTicks(game, 2);
    send([...w, c], at(100));
    runUntil(400, () => near(w[0], at(100), 60));
    const x = [...w, c].map((u) => game.x(u.tile()));
    expect(Math.max(...x) - Math.min(...x)).toBeLessThan(30);
  });

  test("on patrol, it keeps its fighting pace", () => {
    const w = ship(me, at(0));
    let last = w.tile();
    let most = 0;
    for (let i = 0; i < 400; i++) {
      game.executeNextTick();
      most = Math.max(most, game.manhattanDist(last, w.tile()));
      last = w.tile();
    }
    expect(most).toBe(1);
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
    expect(near(w, at(0), 40)).toBe(true);
  });

  test("too hurt to go on, it says so, mends, and goes on", () => {
    me.buildUnit(UnitType.Port, game.ref(CX - 200, CY), {});
    const w = ship(me, at(-100));
    const said = vi.spyOn(game, "displayMessage");
    executeTicks(game, 2);
    send([w], at(100));
    executeTicks(game, 52);
    w.modifyHealth(200 - w.health());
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
