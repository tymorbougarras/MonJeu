import { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  PlayerInfo,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { WarshipExecution } from "@sovnation/engine/execution/WarshipExecution";
import { Game, Player, Unit } from "@sovnation/engine/game/Game";
import { beforeEach, describe, expect, test } from "vitest";
import { setup } from "./util/Setup";
import { roundTrip } from "./util/Snapshot";
import { declareWar, executeTicks } from "./util/utils";

/** SovNation: what a warship does by itself, a war or not. */
let game: Game;
let me: Player;
let them: Player;
let other: Player;

/** Open ocean: water for 110 tiles around it. */
const CX = 720;
const CY = 340;
const at = (dx: number, dy = 0): TileRef => game.ref(CX + dx, CY + dy);

beforeEach(async () => {
  game = await setup("world", { infiniteGold: true, instantBuild: true }, [
    new PlayerInfo("me", PlayerType.Human, null, "me_id"),
    new PlayerInfo("them", PlayerType.Human, null, "them_id"),
    new PlayerInfo("other", PlayerType.Human, null, "other_id"),
  ]);
  me = game.player("me_id");
  them = game.player("them_id");
  other = game.player("other_id");
  let k = 0;
  for (let i = 0; i < game.width() * game.height() && k < 60; i += 997) {
    if (game.isLand(i) && !game.hasOwner(i)) {
      [me, them, other][k++ % 3].conquer(i);
    }
  }
});

function warship(p: Player, tile: TileRef): [Unit, WarshipExecution] {
  const u = p.buildUnit(UnitType.Warship, tile, { patrolTile: tile });
  const ex = new WarshipExecution(u);
  game.addExecution(ex);
  return [u, ex];
}

const near = (u: Unit, tile: TileRef, d: number) =>
  game.euclideanDistSquared(u.tile(), tile) <= d * d;

describe("a merchant run down", () => {
  function merchant(isWar = true): Unit {
    if (isWar) declareWar(game, me, them);
    me.buildUnit(UnitType.Port, shoreOf(me), {});
    const port = them.buildUnit(UnitType.Port, shoreOf(them), {});
    return them.buildUnit(UnitType.TradeShip, at(40), { targetUnit: port });
  }

  test("is fired at once across its bow, unhurt, then taken", () => {
    const ship = merchant();
    const [w] = warship(me, at(0));
    const shells = new Set<number>();
    for (let i = 0; i < 80 && ship.owner() !== me; i++) {
      game.executeNextTick();
      for (const s of me.units(UnitType.Shell)) shells.add(s.id());
    }
    expect(ship.isActive()).toBe(true);
    expect(ship.owner()).toBe(me);
    expect(shells.size).toBe(1);
    executeTicks(game, 20);
    expect(me.units(UnitType.Shell)).toHaveLength(0);
    expect(w.isActive()).toBe(true);
    // Piracy keeps the war going.
    expect(game.wars().between(me, them)!.last).toBeGreaterThan(0);
  });

  test("is one of a country at war: the others pass", () => {
    const ship = merchant(false);
    warship(me, at(0));
    executeTicks(game, 80);
    expect(ship.owner()).toBe(them);
    expect(game.wars().atWar(me, them)).toBe(false);
  });

  test("that shot is part of a saved game", async () => {
    merchant();
    warship(me, at(0));
    for (let i = 0; i < 80 && me.units(UnitType.Shell).length === 0; i++) {
      game.executeNextTick();
    }
    expect(me.units(UnitType.Shell)).toHaveLength(1);
    const { bytes, again } = await roundTrip(game, "world");
    expect(again).toEqual(bytes);
  });
});

/** A shore tile taken for `p`, on the ocean. */
function shoreOf(p: Player): TileRef {
  for (let i = p.smallID() * 5001; ; i += 1) {
    if (game.isOceanShore(i) && !game.hasOwner(i)) {
      p.conquer(i);
      return i;
    }
  }
}

describe("a boat full of soldiers", () => {
  /** On its way to `beach`, 170 tiles from the station: out of gun range. */
  function boat(owner: Player, beach: TileRef): Unit {
    return owner.buildUnit(UnitType.TransportShip, at(-105, -100), {
      troops: 5000,
      targetTile: beach,
    });
  }

  test("bound for its coast is met before it lands", () => {
    const [w, ex] = warship(me, at(20, 0));
    const b = boat(them, shoreOf(me));
    expect(near(w, b.tile(), 130)).toBe(false);
    for (let i = 0; i < 200 && b.isActive(); i++) game.executeNextTick();
    expect(b.isActive()).toBe(false);
    // Then back to its watch.
    executeTicks(game, 300);
    expect(ex.tactic()).toBe("patrol");
    expect(near(w, at(20, 0), 60)).toBe(true);
  });

  test("of a country at war with nobody, bound for another, goes its way", () => {
    const [, ex] = warship(me, at(20, 0));
    const b = boat(them, shoreOf(other));
    for (let i = 0; i < 100; i++) {
      game.executeNextTick();
      expect(ex.tactic()).toBe("patrol");
    }
    expect(b.isActive()).toBe(true);
    declareWar(game, me, them);
    executeTicks(game, 12);
    expect(ex.tactic()).toBe("intercept");
  });

  test("draws two ships at most, the closest", () => {
    const all = [0, 15, 30, 45].map((x) => warship(me, at(x, 20)));
    boat(them, shoreOf(me));
    executeTicks(game, 12);
    const going = all.map(([, ex]) => ex.tactic() === "intercept");
    expect(going.filter(Boolean)).toHaveLength(2);
  });
});
