import { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  PlayerInfo,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { HULLS } from "@sovnation/engine-lib/sea/Hulls";
import { AircraftCarrierExecution } from "@sovnation/engine/execution/air/AircraftCarrierExecution";
import { MoveWarshipExecution } from "@sovnation/engine/execution/MoveWarshipExecution";
import { SubmarineExecution } from "@sovnation/engine/execution/SubmarineExecution";
import { WarshipExecution } from "@sovnation/engine/execution/WarshipExecution";
import { Game, Player, Unit } from "@sovnation/engine/game/Game";
import { beforeEach, describe, expect, test } from "vitest";
import { setup } from "./util/Setup";
import { roundTrip } from "./util/Snapshot";
import { executeTicks } from "./util/utils";

/**
 * SovNation: a ship is where its hull is drawn. It turns and gathers way like
 * one, never through another, and a fleet turns as one.
 */
let game: Game;
let me: Player;

const CX = 720;
const CY = 340;
const at = (dx: number, dy = 0): TileRef => game.ref(CX + dx, CY + dy);

type Sailor = UnitType.Warship | UnitType.AircraftCarrier | UnitType.Submarine;

function ship(tile: TileRef, type: Sailor = UnitType.Warship): Unit {
  const u = me.buildUnit(type, tile, { patrolTile: tile });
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
  const ids = ships.map((s) => s.id());
  game.addExecution(new MoveWarshipExecution(me, ids, to));
}

function hullOf(ship: Unit) {
  const x = game.x(ship.tile());
  const y = game.y(ship.tile());
  return ship.toUpdate().hull ?? { x, y, heading: 0 };
}

/** Points along the middle of its hull. */
function keel(ship: Unit): [number, number][] {
  const { length, width } = HULLS[ship.type()]!;
  const { x, y, heading } = hullOf(ship);
  return Array.from({ length: 13 }, (_, i) => {
    const on = ((length - width) / 2) * (i / 6 - 1);
    return [x + Math.cos(heading) * on, y + Math.sin(heading) * on];
  });
}

/** The water between two hulls: under 0, they touch. */
function between(a: Unit, b: Unit): number {
  let least = Infinity;
  const there = keel(b);
  for (const [x, y] of keel(a)) {
    for (const [ox, oy] of there) {
      least = Math.min(least, Math.hypot(x - ox, y - oy));
    }
  }
  const wide = HULLS[a.type()]!.width + HULLS[b.type()]!.width;
  return least - wide / 2;
}

function touching(ships: readonly Unit[]): number {
  let n = 0;
  for (const [i, a] of ships.entries()) {
    for (const b of ships.slice(i + 1)) if (between(a, b) < 0) n++;
  }
  return n;
}

function fleet(): Unit[] {
  return [
    ship(at(-100), UnitType.AircraftCarrier),
    ...[-24, -12, 12, 24].map((dy) => ship(at(-70, dy))),
    ...[-9, 9].map((dy) => ship(at(-45, dy), UnitType.Submarine)),
  ];
}

const nearest = (u: Unit) =>
  Math.sqrt(game.euclideanDistSquared(u.tile(), u.warshipState().patrolTile!));

beforeEach(async () => {
  game = await setup("world", { infiniteGold: true, instantBuild: true }, [
    new PlayerInfo("me", PlayerType.Human, null, "me_id"),
  ]);
  me = game.player("me_id");
  let k = 0;
  for (let i = 0; i < game.width() * game.height() && k < 20; i += 997) {
    if (!game.isLand(i) || game.hasOwner(i)) continue;
    me.conquer(i);
    k++;
  }
});

describe("one ship", () => {
  test("is on the tile where its hull is drawn, and never jumps", () => {
    const w = ship(at(-60));
    executeTicks(game, 2);
    send([w], at(60));
    let last = hullOf(w);
    for (let i = 0; i < 120; i++) {
      // Half way there, back where it came from.
      if (i === 40) send([w], at(-60, 30));
      game.executeNextTick();
      const hull = hullOf(w);
      expect(game.ref(Math.round(hull.x), Math.round(hull.y))).toBe(w.tile());
      const made = Math.hypot(hull.x - last.x, hull.y - last.y);
      expect(made).toBeLessThan(HULLS[UnitType.Warship]!.top * 1.3);
      const turned = Math.abs(hull.heading - last.heading);
      // From rest, it heads at once where it is sent.
      if (i > 3) expect(turned).toBeLessThan(0.4);
      last = hull;
    }
  });

  test("lies still at its post, and costs nothing more", () => {
    const w = ship(at(0));
    executeTicks(game, 2);
    send([w], at(30, 10));
    executeTicks(game, 120);
    expect(w.tile()).toBe(at(30, 10));
    const lying = JSON.stringify(hullOf(w));
    executeTicks(game, 50);
    expect(JSON.stringify(hullOf(w))).toBe(lying);
  });
});

describe("a fleet", () => {
  test("turns back without two hulls ever touching", () => {
    const ships = fleet();
    executeTicks(game, 20);
    let touches = 0;
    let turned = 0;
    for (const to of [at(60), at(-60, 20), at(50, -30)]) {
      const before = hullOf(ships[0]).heading;
      send(ships, to);
      for (let i = 0; i < 90; i++) {
        game.executeNextTick();
        touches += touching(ships);
      }
      if (Math.cos(hullOf(ships[0]).heading - before) < 0) turned++;
    }
    expect(touches).toBe(0);
    // It did turn, the carrier too.
    expect(turned).toBeGreaterThanOrEqual(2);
  });

  test("arrives together, each at its own place", () => {
    const ships = fleet();
    executeTicks(game, 20);
    send(ships, at(90));
    executeTicks(game, 5);
    expect(new Set(ships.map((s) => s.warshipState().patrolTile)).size).toBe(
      ships.length,
    );
    const there = ships.map(() => Infinity);
    for (let i = 0; i < 260; i++) {
      game.executeNextTick();
      ships.forEach((s, k) => {
        if (there[k] === Infinity && nearest(s) <= 8) there[k] = i;
      });
    }
    expect(Math.max(...there)).toBeLessThan(200);
    expect(Math.max(...there) - Math.min(...there)).toBeLessThan(70);
    expect(touching(ships)).toBe(0);
  });

  test("goes on the same way from a saved game", async () => {
    const ships = fleet();
    executeTicks(game, 20);
    send(ships, at(90));
    executeTicks(game, 30);
    send(ships, at(-90, 20));
    executeTicks(game, 12);
    const { bytes, again, restored } = await roundTrip(game, "world");
    expect(again).toEqual(bytes);
    executeTicks(game, 80);
    executeTicks(restored, 80);
    const copies = new Map(
      restored
        .player("me_id")
        .units()
        .map((u) => [u.id(), u]),
    );
    for (const s of ships) {
      expect(copies.get(s.id())!.toUpdate().hull).toEqual(hullOf(s));
    }
  });
});

test("two sister ships in each other's way swap their posts", () => {
  const [a, b] = [ship(at(0)), ship(at(18))];
  executeTicks(game, 2);
  send([a, b], at(9));
  executeTicks(game, 2);
  // Each with the other's place to go to, bow to bow.
  const west = at(-6);
  const east = at(24);
  for (const [s, post] of [
    [a, east],
    [b, west],
  ] as const) {
    s.updateWarshipState({ patrolTile: post });
    s.setTargetTile(undefined);
  }
  let touches = 0;
  for (let i = 0; i < 200; i++) {
    game.executeNextTick();
    touches += touching([a, b]);
  }
  expect(touches).toBe(0);
  const posts = [a, b].map((s) => s.warshipState().patrolTile);
  expect(new Set(posts)).toEqual(new Set([west, east]));
  for (const s of [a, b]) expect(nearest(s)).toBeLessThan(6);
});
