/** SovNation: the great straits, and the toll of whoever holds one. */

import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  PlayerInfo,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import {
  PASSAGE_RANGE,
  passageAt,
  PASSAGES,
  passageTiles,
  tollOf,
} from "@sovnation/engine-lib/game/Passages";
import { genTerrainFromBin } from "@sovnation/engine-lib/game/TerrainMapLoader";
import { collectTolls } from "@sovnation/engine/execution/fleet/Tolls";
import type { FleetMission } from "@sovnation/engine/game/Fleet";
import type { Game, Player, Unit } from "@sovnation/engine/game/Game";
import fs from "fs";
import path from "path";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { setup } from "./util/Setup";
import { declareWar } from "./util/utils";

vi.mock("@sovnation/engine-lib/game/Passages", async (original) => {
  const real =
    await original<typeof import("@sovnation/engine-lib/game/Passages")>();
  // On the small map of the tests, the passage is out in the Atlantic.
  return {
    ...real,
    passageTiles: (map: Game) =>
      map.width() === 2000 ? [map.ref(720, 340)] : real.passageTiles(map),
  };
});

describe("the passages of the Earth", () => {
  const dir = path.join(__dirname, "../resources/maps/world4000");
  const { map } = JSON.parse(
    fs.readFileSync(path.join(dir, "manifest.json"), "utf8"),
  );

  test("lie in water, far from each other", async () => {
    const terrain = await genTerrainFromBin(
      map,
      new Uint8Array(fs.readFileSync(path.join(dir, "map.bin"))),
    );
    const tiles = passageTiles(terrain) as TileRef[];
    expect(tiles).toHaveLength(PASSAGES.length);
    tiles.forEach((tile, i) => {
      expect(tile, PASSAGES[i].id).not.toBeNull();
      expect(terrain.isWater(tile), PASSAGES[i].id).toBe(true);
      // Wide enough for ships to lie in it.
      expect(terrain.magnitude(tile), PASSAGES[i].id).toBeGreaterThan(0);
      expect(passageAt(terrain, tile)).toBe(i);
      for (const other of tiles.slice(0, i)) {
        expect(terrain.euclideanDistSquared(tile, other)).toBeGreaterThan(
          (2 * PASSAGE_RANGE) ** 2,
        );
      }
    });
    // The middle of the Atlantic is no passage.
    expect(passageAt(terrain, terrain.ref(1450, 900))).toBeNull();
  });
});

describe("a toll", () => {
  let game: Game;
  let me: Player;
  let trader: Player;
  let far: Unit;

  beforeEach(async () => {
    game = await setup("world", { infiniteGold: false, instantBuild: true }, [
      new PlayerInfo("me", PlayerType.Human, null, "me_id"),
      new PlayerInfo("trader", PlayerType.Human, null, "trader_id"),
    ]);
    me = game.player("me_id");
    trader = game.player("trader_id");
    const shores: TileRef[] = [];
    for (let i = 0; shores.length < 2; i++) {
      if (game.isOceanShore(i)) shores.push(i);
    }
    me.conquer(shores[0]);
    trader.conquer(shores[1]);
    trader.addGold(10_000_000n);
    far = trader.buildUnit(UnitType.Port, shores[1], {});
  });

  const merchant = (dx: number) => {
    const ship = trader.buildUnit(UnitType.TradeShip, game.ref(720 + dx, 340), {
      targetUnit: far,
    });
    ship.setVoyage(400);
    return ship;
  };
  const mission = (): FleetMission =>
    ({ passage: 0, gold: 0 }) as unknown as FleetMission;
  const guard = () => {
    const tile = game.ref(720, 345);
    me.addGold(100_000_000n);
    return me.buildUnit(UnitType.Warship, tile, { patrolTile: tile });
  };
  /** The tolls of `ticks`, from the start of a round. */
  const hold = (m: FleetMission, crew: Unit[], ticks: number) => {
    for (let t = 0; t < ticks; t += 10) collectTolls(game, me, m, crew, t);
  };

  test("is a quarter of the cargo, once a voyage", () => {
    const ship = merchant(3);
    const whole = Number(game.config().tradeShipGold(400, trader));
    const crew = [guard()];
    const before = me.gold();
    const m = mission();
    hold(m, crew, 300);
    expect(Number(me.gold() - before)).toBe(tollOf(whole));
    expect(m.gold).toBe(tollOf(whole));
    expect(ship.cargoLeft()).toBe(750);
    expect(ship.tollsPaid()).toBe(1);
  });

  test("goes by how many ships are there to ask for it", () => {
    for (let i = 0; i < 8; i++) merchant(i);
    const crew = [guard(), guard()];
    const m = mission();
    hold(m, crew, 200);
    const paid = trader
      .units(UnitType.TradeShip)
      .filter((s) => s.tollsPaid() > 0);
    expect(paid).toHaveLength(4);
    expect(paid).toContain(trader.units(UnitType.TradeShip)[0]);
  });

  test("is asked neither of a friend nor of an enemy", () => {
    const ship = merchant(3);
    const crew = [guard()];
    declareWar(game, me, trader);
    hold(mission(), crew, 200);
    expect(ship.tollsPaid()).toBe(0);
    // Out of reach: nobody pays either.
    const away = merchant(PASSAGE_RANGE + 5);
    hold(mission(), crew, 200);
    expect(away.tollsPaid()).toBe(0);
  });
});
