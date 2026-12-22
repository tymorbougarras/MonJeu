import {
  GameMapType,
  PlayerInfo,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import {
  canLandOn,
  CONTINENTS,
  continentOf,
  continentsUnder,
} from "@sovnation/engine-lib/game/Continents";
import { AirliftExecution } from "@sovnation/engine/execution/air/AirliftExecution";
import { TransportShipExecution } from "@sovnation/engine/execution/TransportShipExecution";
import { Game, Player, Unit } from "@sovnation/engine/game/Game";
import { canBuildTransportShip } from "@sovnation/engine/game/TransportShipUtils";
import fs from "fs";
import { setup } from "./util/Setup";
import { executeTicks } from "./util/utils";

/**
 * SovNation: on the Earth map, nobody lands on another continent without an
 * aircraft carrier near that coast. Played on the real map, World 4000.
 */
const WORLD = "../../../resources/maps/world4000";
let game: Game;
let me: Player;
let them: Player;

/** Land within `r` tiles of (x, y), for `p`. */
function land(p: Player, x: number, y: number, r: number) {
  for (let dx = -r; dx <= r; dx++) {
    for (let dy = -r; dy <= r; dy++) {
      const t = game.ref(x + dx, y + dy);
      if (game.isLand(t) && !game.isImpassable(t)) p.conquer(t);
    }
  }
}

function water(x: number, y: number) {
  const t = game.ref(x, y);
  expect(game.isWater(t)).toBe(true);
  return t;
}

function carrier(p: Player, x: number, y: number): Unit {
  const t = water(x, y);
  return p.buildUnit(UnitType.AircraftCarrier, t, { patrolTile: t });
}

describe("continents", () => {
  beforeEach(async () => {
    game = await setup(WORLD, { gameMap: GameMapType.World4000 }, [
      new PlayerInfo("me", PlayerType.Human, null, "me_id"),
      new PlayerInfo("them", PlayerType.Human, null, "them_id"),
    ]);
    me = game.player("me_id");
    them = game.player("them_id");
    me.addTroops(1_000_000);
    them.addTroops(1_000_000);
  });

  test("every country's capital stands on its continent", () => {
    const manifest = JSON.parse(
      fs.readFileSync("resources/maps/world4000/manifest.json", "utf8"),
    ) as { nations: { name: string; coordinates: [number, number] }[] };
    const on = new Map<string, string[]>(CONTINENTS.map((c) => [c, []]));
    for (const n of manifest.nations) {
      const [x, y] = n.coordinates;
      on.get(CONTINENTS[continentOf(game, game.ref(x, y))])!.push(n.name);
    }
    expect(on.get("oceania")).toEqual([
      "Hawaii",
      "Australia",
      "Fiji",
      "Nawan-mirri",
      "New Zealand",
      "Papua New Guinea",
    ]);
    expect(on.get("south_america")).toEqual([
      "Amazonas",
      "Argentina",
      "Bolivia",
      "Brazil",
      "Chile",
      "Colombia",
      "Peru",
      "Venezuela",
    ]);
    for (const [continent, names] of [
      ["north_america", ["Alaska", "Greenland", "Nicaragua"]],
      ["europe", ["Iceland", "Ireland", "Italy", "Greece", "Ukraine"]],
      ["africa", ["Tunisia", "Morocco", "Egypt", "Madagascar", "Somalia"]],
      ["asia", ["Türkiye", "Siberia", "Japan", "Yemen", "Indonesia"]],
    ] as const) {
      for (const name of names) expect(on.get(continent)).toContain(name);
    }
  });

  test("Tunisia can't sail to Italy without a carrier, but to Algeria it can", () => {
    land(me, 2030, 650, 14);
    const sicily = game.ref(2086, 614);
    land(them, 2086, 614, 9);
    expect(me.continents()).toBe(1 << CONTINENTS.indexOf("africa"));
    expect(canBuildTransportShip(game, me, sicily)).toBe(false);
    expect(me.canBuild(UnitType.TransportShip, sicily)).toBe(false);
    // The other way round just as much.
    expect(canBuildTransportShip(game, them, game.ref(2030, 650))).toBe(false);

    const ship = carrier(me, 2070, 640);
    expect(canBuildTransportShip(game, me, sicily)).not.toBe(false);
    // Badly hit, it is out of service.
    ship.updateWarshipState({ state: "retreating" });
    expect(canBuildTransportShip(game, me, sicily)).toBe(false);
    // Another country's carrier is no help.
    carrier(them, 2071, 640);
    expect(canBuildTransportShip(game, me, sicily)).toBe(false);
  });

  test("a boat turns back when its carrier is lost on the way, and lands under it", () => {
    land(me, 2030, 650, 14);
    land(them, 2086, 614, 9);
    const ship = carrier(me, 2070, 640);
    const sail = () => {
      game.addExecution(
        new TransportShipExecution(me, game.ref(2086, 614), 100_000),
      );
      executeTicks(game, 3);
      expect(me.units(UnitType.TransportShip)).toHaveLength(1);
    };
    const arrive = () => {
      for (let i = 0; i < 600 && me.unitCount(UnitType.TransportShip); i++) {
        game.executeNextTick();
      }
      expect(me.unitCount(UnitType.TransportShip)).toBe(0);
    };
    const owned = them.numTilesOwned();
    sail();
    ship.delete(false);
    arrive();
    expect(them.numTilesOwned()).toBe(owned);

    carrier(me, 2070, 640);
    sail();
    arrive();
    expect(them.numTilesOwned()).toBeLessThan(owned);
    // Now it holds land in Europe, the rule is met without a carrier.
    expect(continentsUnder(game, me.borderTiles())).toBe(
      (1 << CONTINENTS.indexOf("africa")) | (1 << CONTINENTS.indexOf("europe")),
    );
    expect(me.continents()).toBe(continentsUnder(game, me.borderTiles()));
  });

  test("Suez is a canal: Egypt walks and sails into Asia, carrier or not", () => {
    let crossed = 0;
    for (let y = 690; y < 760; y++) {
      for (let x = 2270; x < 2330; x++) {
        const t = game.ref(x, y);
        if (!game.isLand(t) || game.isImpassable(t)) continue;
        if (CONTINENTS[continentOf(game, t)] === "africa") me.conquer(t);
      }
    }
    expect(me.continents()).toBe(1 << CONTINENTS.indexOf("africa"));
    for (let y = 690; y < 760; y++) {
      for (let x = 2270; x < 2330; x++) {
        const t = game.ref(x, y);
        if (!game.isLand(t) || game.hasOwner(t)) continue;
        if (canLandOn(game, me, t)) crossed++;
      }
    }
    expect(crossed).toBeGreaterThan(0);
  });

  test("planes follow the same rule, and turn back when the carrier is lost", () => {
    land(me, 2030, 650, 14);
    land(them, 2086, 614, 9);
    me.buildUnit(UnitType.Airport, game.ref(2030, 650), {});
    const drop = game.ref(2086, 614);
    const troops = me.troops();
    game.addExecution(new AirliftExecution(me, drop, 100_000));
    executeTicks(game, 2);
    expect(me.unitCount(UnitType.TransportPlane)).toBe(0);
    expect(me.troops()).toBeGreaterThanOrEqual(troops);

    const ship = carrier(me, 2070, 640);
    game.addExecution(new AirliftExecution(me, drop, 100_000));
    executeTicks(game, 2);
    expect(me.unitCount(UnitType.TransportPlane)).toBe(1);
    ship.delete(false);
    const owned = them.numTilesOwned();
    executeTicks(game, 60);
    expect(me.unitCount(UnitType.TransportPlane)).toBe(0);
    expect(them.numTilesOwned()).toBe(owned);
  });

  test("any other map is one world", async () => {
    game = await setup("big_plains", {}, [
      new PlayerInfo("me", PlayerType.Human, null, "me_id"),
    ]);
    me = game.player("me_id");
    me.conquer(game.ref(5, 5));
    expect(canLandOn(game, me, game.ref(190, 190))).toBe(true);
  });
});
