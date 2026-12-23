import { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  PlayerInfo,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import {
  ISLET_BOATS,
  ISLET_TILES,
  MAX_BOATS,
} from "@sovnation/engine-lib/game/Balance";
import {
  boatsLeft,
  boatsLeftForMainland,
  isIslet,
  mostBoats,
} from "@sovnation/engine-lib/game/Islets";
import { TransportShipExecution } from "@sovnation/engine/execution/TransportShipExecution";
import { Game, Player } from "@sovnation/engine/game/Game";
import { beforeEach, describe, expect, test } from "vitest";
import { setup } from "./util/Setup";

/**
 * SovNation: small islands take boats of their own, so that an archipelago
 * is not stuck at the fourth click (world test map, real islands).
 */
let game: Game;
let me: Player;
/** Free land across the water: small islands, and a bigger land. */
let islets: TileRef[];
let mainland: TileRef;

const sail = (to: TileRef) => {
  game.addExecution(new TransportShipExecution(me, to, 10));
  game.executeNextTick();
  game.executeNextTick();
};
/** Boats at sea, whatever the map, bound for `to`. */
const boatsTo = (to: TileRef, count: number) => {
  for (let i = 0; i < count; i++) {
    me.buildUnit(UnitType.TransportShip, home, { troops: 10, targetTile: to });
  }
};
let home: TileRef;

function pieceOf(start: TileRef, most: number): Set<TileRef> {
  const seen = new Set([start]);
  for (const t of seen) {
    if (seen.size > most) break;
    for (const n of game.neighbors(t)) if (game.isLand(n)) seen.add(n);
  }
  return seen;
}

beforeEach(async () => {
  game = await setup("world", { infiniteTroops: true }, [
    new PlayerInfo("me", PlayerType.Human, null, "me_id"),
  ]);
  me = game.player("me_id");
  // One shore tile of each piece of land, on the ocean.
  const seen = new Set<TileRef>();
  const small: TileRef[] = [];
  const big: TileRef[] = [];
  game.forEachTile((t) => {
    if (seen.has(t) || !game.isLand(t) || !game.isOceanShore(t)) return;
    if (game.isImpassable(t)) return;
    const piece = pieceOf(t, ISLET_TILES);
    for (const p of piece) seen.add(p);
    (piece.size <= ISLET_TILES ? small : big).push(t);
  });
  // Home: the first big shore with ten islands and another big land around.
  for (const h of big) {
    const near = (list: TileRef[]) =>
      list.filter((t) => game.manhattanDist(t, h) < 260);
    const land = pieceOf(h, 4000);
    const others = near(big).filter((t) => !land.has(t));
    me.conquer(h);
    const reached = near(small).filter(
      (t) => me.canBuild(UnitType.TransportShip, t) !== false,
    );
    const other = others.find(
      (t) => me.canBuild(UnitType.TransportShip, t) !== false,
    );
    if (reached.length >= MAX_BOATS + ISLET_BOATS && other !== undefined) {
      home = h;
      islets = reached;
      mainland = other;
      return;
    }
    me.relinquish(h);
  }
  throw new Error("no archipelago on the map");
});

describe("Boats to small islands", () => {
  test("a small island is one by its land, not by who holds it", () => {
    for (const t of islets) expect(isIslet(game, t)).toBe(true);
    expect(isIslet(game, mainland)).toBe(false);
    expect(isIslet(game, home)).toBe(false);
    const water = game.neighbors(islets[0]).find((t) => game.isWater(t))!;
    expect(isIslet(game, water)).toBe(false);
    me.conquer(islets[0]);
    expect(isIslet(game, islets[0])).toBe(true);
  });

  test("boats on their way to small islands leave the three others free", () => {
    boatsTo(islets[0], ISLET_BOATS);
    expect(boatsLeftForMainland(game, me)).toBe(MAX_BOATS);
    expect(me.canBuild(UnitType.TransportShip, mainland)).not.toBe(false);
    // Past their own places they take the others'.
    boatsTo(islets[1], 1);
    expect(boatsLeftForMainland(game, me)).toBe(MAX_BOATS - 1);
    expect(boatsLeft(game, me, islets[2])).toBe(MAX_BOATS - 1);
  });

  test("with three boats at sea, an island can still be taken, no other land", () => {
    boatsTo(mainland, MAX_BOATS);
    expect(me.canBuild(UnitType.TransportShip, mainland)).toBe(false);
    expect(me.canBuild(UnitType.TransportShip, islets[0])).not.toBe(false);
    expect(boatsLeft(game, me, mainland)).toBe(0);
    expect(boatsLeft(game, me, islets[0])).toBe(ISLET_BOATS);
    expect(mostBoats(game, mainland)).toBe(MAX_BOATS);
    expect(mostBoats(game, islets[0])).toBe(MAX_BOATS + ISLET_BOATS);
  });

  test("an order to an island really sails with three boats at sea, and not past the last place", () => {
    boatsTo(mainland, MAX_BOATS);
    sail(mainland);
    expect(me.unitCount(UnitType.TransportShip)).toBe(MAX_BOATS);
    sail(islets[0]);
    expect(me.unitCount(UnitType.TransportShip)).toBe(MAX_BOATS + 1);
    boatsTo(islets[1], ISLET_BOATS - 1);
    sail(islets[2]);
    expect(me.unitCount(UnitType.TransportShip)).toBe(MAX_BOATS + ISLET_BOATS);
  });

  test("none sails where boats are switched off", () => {
    expect(boatsLeft(game, me, islets[0], 0)).toBe(0);
    expect(mostBoats(game, islets[0], 0)).toBe(0);
  });
});
