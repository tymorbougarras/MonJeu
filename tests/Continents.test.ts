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
  shoresOf,
  ShoresKept,
  shoresUnder,
} from "@sovnation/engine-lib/game/Continents";
import { TileSet } from "@sovnation/engine-lib/game/TileSet";
import { PseudoRandom } from "@sovnation/engine-lib/PseudoRandom";
import { AirliftExecution } from "@sovnation/engine/execution/air/AirliftExecution";
import { TransportShipExecution } from "@sovnation/engine/execution/TransportShipExecution";
import { Game, Player, Unit } from "@sovnation/engine/game/Game";
import { canBuildTransportShip } from "@sovnation/engine/game/TransportShipUtils";
import fs from "fs";
import { setup } from "./util/Setup";
import { executeTicks } from "./util/utils";

/**
 * SovNation: on the Earth map, a sea is open to everybody around it, and an
 * ocean takes an aircraft carrier near the coast to land on. Played on the
 * real map, World 4000.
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

/** The shore nearest a place on Earth. */
function shore([lat, lon]: [number, number]): number {
  const x = Math.round(((lon + 169.6) / 362.7) * game.width());
  const y = Math.round(((90.3 - lat) / 175.5) * game.height());
  for (let r = 0; r < 60; r++) {
    for (let dx = -r; dx <= r; dx++) {
      for (let dy = -r; dy <= r; dy++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const t = game.ref(x + dx, y + dy);
        if (game.isShore(t) && !game.isImpassable(t)) return t;
      }
    }
  }
  throw new Error(`no shore near ${lat}, ${lon}`);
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

  // Latitude and longitude of the coasts.
  const CITY = {
    aden: [12.8, 45],
    alexandria: [31.2, 29.9],
    algiers: [36.8, 3],
    antalya: [36.9, 30.7],
    athens: [37.9, 23.7],
    baku: [40.4, 49.9],
    barranquilla: [11, -74.8],
    benghazi: [32.1, 20],
    brest: [48.4, -4.5],
    buenosAires: [-34.6, -58.4],
    cadiz: [36.5, -6.3],
    cagliari: [39.2, 9.1],
    capeTown: [-33.9, 18.4],
    casablanca: [33.6, -7.6],
    colombo: [6.9, 79.9],
    darwin: [-12.4, 130.8],
    djibouti: [11.6, 43.1],
    freetown: [8.5, -13.2],
    honolulu: [21.3, -157.9],
    istanbul: [41, 28.9],
    jakarta: [-6.1, 106.8],
    jeddah: [21.5, 39.2],
    lisbon: [38.7, -9.3],
    losAngeles: [33.7, -118.2],
    marseille: [43.3, 5.4],
    miami: [25.8, -80.2],
    mogadishu: [2, 45.3],
    mumbai: [19, 72.8],
    naples: [40.8, 14.2],
    newYork: [40.7, -74],
    odessa: [46.5, 30.7],
    palermo: [38.1, 13.4],
    perth: [-31.9, 115.9],
    portMoresby: [-9.5, 147.2],
    portSudan: [19.6, 37.2],
    recife: [-8, -34.9],
    reggio: [38.1, 15.6],
    reykjavik: [64.1, -21.9],
    sanFrancisco: [37.8, -122.5],
    southampton: [50.9, -1.4],
    sydney: [-33.9, 151.2],
    tangier: [35.8, -5.8],
    tasiilaq: [65.6, -37.6],
    timor: [-8.6, 125.6],
    tokyo: [35.6, 139.8],
    tunis: [36.8, 10.2],
    turkmenbashi: [40, 53],
    valparaiso: [-33, -71.6],
  } satisfies Record<string, [number, number]>;
  type City = keyof typeof CITY;

  /** Whether a country with nothing but the land around `from` may sail. */
  function open(from: City, to: City): boolean {
    const a = shore(CITY[from]);
    land(me, game.x(a), game.y(a), 3);
    const allowed = canLandOn(game, me, shore(CITY[to]));
    land(them, game.x(a), game.y(a), 3);
    return allowed;
  }

  test("a sea is open to every country around it", () => {
    const pairs: [City, City][] = [
      ["tunis", "cagliari"],
      ["tunis", "palermo"],
      ["tunis", "reggio"],
      ["tunis", "naples"],
      ["tangier", "cadiz"],
      ["casablanca", "lisbon"],
      ["algiers", "marseille"],
      ["benghazi", "athens"],
      ["antalya", "alexandria"],
      ["istanbul", "odessa"],
      ["portSudan", "jeddah"],
      ["djibouti", "aden"],
      ["miami", "barranquilla"],
      ["reykjavik", "tasiilaq"],
      ["darwin", "timor"],
      ["darwin", "jakarta"],
      ["portMoresby", "darwin"],
      ["baku", "turkmenbashi"],
    ];
    for (const [a, b] of pairs) {
      expect([a, b, open(a, b)]).toEqual([a, b, true]);
      expect([b, a, open(b, a)]).toEqual([b, a, true]);
    }
  });

  test("an ocean is not", () => {
    const pairs: [City, City][] = [
      ["recife", "freetown"],
      ["newYork", "brest"],
      ["newYork", "southampton"],
      ["newYork", "lisbon"],
      ["miami", "casablanca"],
      ["buenosAires", "capeTown"],
      ["sanFrancisco", "tokyo"],
      ["losAngeles", "honolulu"],
      ["valparaiso", "sydney"],
      ["mogadishu", "mumbai"],
      ["perth", "colombo"],
    ];
    for (const [a, b] of pairs) {
      expect([a, b, open(a, b)]).toEqual([a, b, false]);
      expect([b, a, open(b, a)]).toEqual([b, a, false]);
    }
  });

  test("no two shores that face each other are kept apart", () => {
    // The shores of each square of 16 tiles, by the seas they are on.
    const SIDE = 16;
    const wide = Math.ceil(game.width() / SIDE);
    const squares = new Map<number, Set<number>>();
    game.forEachTile((t) => {
      if (!game.isShore(t) || game.isImpassable(t) || !game.isLand(t)) return;
      const at =
        Math.floor(game.y(t) / SIDE) * wide + Math.floor(game.x(t) / SIDE);
      let on = squares.get(at);
      if (on === undefined) squares.set(at, (on = new Set()));
      on.add(shoresOf(game, t));
    });
    const apart: string[] = [];
    for (const [at, on] of squares) {
      for (let dy = 0; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const facing = squares.get(at + dy * wide + dx);
          if (facing === undefined) continue;
          for (const a of on) {
            for (const b of facing) {
              if ((a & b) !== 0) continue;
              const x = (at % wide) * SIDE;
              apart.push(`${x},${Math.floor(at / wide) * SIDE}`);
            }
          }
        }
      }
    }
    expect(squares.size).toBeGreaterThan(1000);
    expect([...new Set(apart)]).toEqual([]);
  });

  /** Me in Tunisia, them in Sardinia. */
  function mediterranean() {
    land(me, 2030, 650, 14);
    const cagliari = shore(CITY.cagliari);
    land(them, game.x(cagliari), game.y(cagliari), 9);
    return cagliari;
  }

  test("Tunisia sails to Sardinia, lands there, and needs no carrier", () => {
    const cagliari = mediterranean();
    expect(canBuildTransportShip(game, me, cagliari)).not.toBe(false);
    expect(me.canBuild(UnitType.TransportShip, cagliari)).not.toBe(false);
    // The other way round just as much.
    expect(canBuildTransportShip(game, them, shore(CITY.tunis))).not.toBe(
      false,
    );
    const owned = them.numTilesOwned();
    game.addExecution(new TransportShipExecution(me, cagliari, 100_000));
    executeTicks(game, 3);
    expect(me.units(UnitType.TransportShip)).toHaveLength(1);
    arrive();
    expect(them.numTilesOwned()).toBeLessThan(owned);
    const bits = me.continents();
    for (const c of ["africa", "europe"] as const) {
      expect(bits & (1 << CONTINENTS.indexOf(c))).not.toBe(0);
    }
    expect(bits).toBe(shoresUnder(game, me.borderTiles()));
  });

  test("a country's shores are kept up to date as its land comes and goes", () => {
    const random = new PseudoRandom(5);
    const tiles = new TileSet();
    const kept = new ShoresKept(game, tiles);
    expect(kept.read()).toBe(0);
    for (let round = 0; round < 60; round++) {
      // It loses most of its land at times, whole continents of it.
      const left = random.chance(4) ? 3 : tiles.size;
      for (const tile of [...tiles].slice(left)) tiles.delete(tile);
      for (let i = random.nextInt(0, 6); i > 0; i--) {
        const tile = game.ref(
          random.nextInt(0, game.width()),
          random.nextInt(0, game.height()),
        );
        tiles.add(tile);
        kept.gained(tile);
      }
      const [first] = tiles;
      if (first !== undefined && random.chance(2)) tiles.delete(first);
      expect(kept.read()).toBe(shoresUnder(game, tiles));
    }
  });

  /** Me around Freetown, them around Recife: the narrowest of the Atlantic. */
  function atlantic() {
    const freetown = shore(CITY.freetown);
    land(me, game.x(freetown), game.y(freetown), 14);
    const recife = shore(CITY.recife);
    land(them, game.x(recife), game.y(recife), 9);
    return recife;
  }
  /** Off Recife. */
  const OFF: [number, number] = [1560, 1160];

  function arrive() {
    for (let i = 0; i < 1500 && me.unitCount(UnitType.TransportShip); i++) {
      game.executeNextTick();
    }
    expect(me.unitCount(UnitType.TransportShip)).toBe(0);
  }

  test("Africa can't sail to Brazil without a carrier", () => {
    const recife = atlantic();
    expect(me.continents()).toBe(1 << CONTINENTS.indexOf("africa"));
    expect(canBuildTransportShip(game, me, recife)).toBe(false);
    expect(me.canBuild(UnitType.TransportShip, recife)).toBe(false);
    // The other way round just as much.
    expect(canBuildTransportShip(game, them, shore(CITY.freetown))).toBe(false);

    const ship = carrier(me, ...OFF);
    expect(canBuildTransportShip(game, me, recife)).not.toBe(false);
    // Badly hit, it is out of service.
    ship.updateWarshipState({ state: "retreating" });
    expect(canBuildTransportShip(game, me, recife)).toBe(false);
    // Another country's carrier is no help.
    carrier(them, OFF[0] + 1, OFF[1]);
    expect(canBuildTransportShip(game, me, recife)).toBe(false);
  });

  test("a boat turns back when its carrier is lost on the way, and lands under it", () => {
    const recife = atlantic();
    const ship = carrier(me, ...OFF);
    const sail = () => {
      game.addExecution(new TransportShipExecution(me, recife, 100_000));
      executeTicks(game, 3);
      expect(me.units(UnitType.TransportShip)).toHaveLength(1);
    };
    const owned = them.numTilesOwned();
    sail();
    ship.delete(false);
    arrive();
    expect(them.numTilesOwned()).toBe(owned);

    carrier(me, ...OFF);
    sail();
    arrive();
    expect(them.numTilesOwned()).toBeLessThan(owned);
    // Now it holds land in South America, the rule is met without a carrier.
    expect(me.continents()).toBe(
      (1 << CONTINENTS.indexOf("africa")) |
        (1 << CONTINENTS.indexOf("south_america")),
    );
  });

  test("planes follow the same rule, and turn back when the carrier is lost", () => {
    const recife = atlantic();
    const freetown = shore(CITY.freetown);
    me.buildUnit(UnitType.Airport, freetown, {});
    const troops = me.troops();
    game.addExecution(new AirliftExecution(me, recife, 100_000));
    executeTicks(game, 2);
    expect(me.unitCount(UnitType.TransportPlane)).toBe(0);
    expect(me.troops()).toBeGreaterThanOrEqual(troops);

    const ship = carrier(me, ...OFF);
    game.addExecution(new AirliftExecution(me, recife, 100_000));
    executeTicks(game, 2);
    expect(me.unitCount(UnitType.TransportPlane)).toBe(1);
    ship.delete(false);
    const owned = them.numTilesOwned();
    executeTicks(game, 60);
    expect(me.unitCount(UnitType.TransportPlane)).toBe(0);
    expect(them.numTilesOwned()).toBe(owned);
  });

  test("planes cross a sea freely", () => {
    const cagliari = mediterranean();
    me.buildUnit(UnitType.Airport, game.ref(2030, 650), {});
    game.addExecution(new AirliftExecution(me, cagliari, 100_000));
    executeTicks(game, 2);
    expect(me.unitCount(UnitType.TransportPlane)).toBe(1);
  });

  test("Suez: Egypt walks and sails into Asia, carrier or not", () => {
    let asia = 0;
    for (let y = 690; y < 760; y++) {
      for (let x = 2270; x < 2330; x++) {
        const t = game.ref(x, y);
        if (!game.isLand(t) || game.isImpassable(t)) continue;
        if (CONTINENTS[continentOf(game, t)] === "africa") me.conquer(t);
        else asia++;
      }
    }
    expect(asia).toBeGreaterThan(0);
    for (let y = 690; y < 760; y++) {
      for (let x = 2270; x < 2330; x++) {
        const t = game.ref(x, y);
        if (!game.isLand(t) || game.hasOwner(t)) continue;
        expect(canLandOn(game, me, t)).toBe(true);
      }
    }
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
