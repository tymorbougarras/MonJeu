/**
 * Warships with no ship to fight shell the coast of a country at war.
 */

import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  PlayerInfo,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import {
  GUN_HOLD_TICKS,
  shellsNeeded,
  SHORE_SHELL_MEMORY_TICKS,
} from "@sovnation/engine-lib/game/SeaRules";
import {
  STRIKE_KNOCKOUT_TICKS,
  STRIKE_SHELTER_TICKS,
} from "@sovnation/engine-lib/game/StrikeRules";
import { CoastalBatteryExecution } from "@sovnation/engine/execution/CoastalBatteryExecution";
import {
  shellBuilding,
  shoreTarget,
} from "@sovnation/engine/execution/strike/ShoreFire";
import { WarshipExecution } from "@sovnation/engine/execution/WarshipExecution";
import type { Game, Player, Unit } from "@sovnation/engine/game/Game";
import { beforeEach, describe, expect, test } from "vitest";
import { setup } from "./util/Setup";
import { declareWar } from "./util/utils";

let game: Game;
let me: Player;
let foe: Player;
/** Land by the sea, all of it the enemy's but for a corner. */
let land: TileRef[];
let sea: TileRef;

const info = (name: string) =>
  new PlayerInfo(name, PlayerType.Human, null, name);
const build = (type: UnitType, i = 0) =>
  foe.buildUnit(type as UnitType.Port, land[i], {});
const ship = (at: TileRef = sea): Unit =>
  me.buildUnit(UnitType.Warship, at, { patrolTile: at });
const step = (n: number) => {
  for (let i = 0; i < n; i++) game.executeNextTick();
};
const shell = (building: Unit, n: number) => {
  for (let i = 0; i < n; i++) shellBuilding(game, building);
};

beforeEach(async () => {
  game = await setup("half_land_half_ocean", {
    infiniteGold: true,
    instantBuild: true,
    infiniteTroops: true,
  });
  me = game.addPlayer(info("me"));
  foe = game.addPlayer(info("foe"));
  const all: TileRef[] = [];
  game.forEachTile((t) => {
    if (game.isLand(t)) all.push(t);
  });
  all.forEach((t, i) => (i < 4 ? me : foe).conquer(t));
  land = all.slice(4).filter((t) => (game.x(t) + game.y(t)) % 3 === 0);
  game.forEachTile((t) => {
    if (game.isWater(t) && !game.isShoreline(t)) sea = t;
  });
  declareWar(game, me, foe);
});

describe("shells on the land", () => {
  test("silence a gun for as long as they fall", () => {
    const gun = build(UnitType.CoastalBattery);
    const need = shellsNeeded(UnitType.CoastalBattery, 1);
    shell(gun, need - 1);
    expect(gun.isUnderConstruction()).toBe(false);
    shell(gun, 1);
    expect(gun.isUnderConstruction()).toBe(true);
    step(GUN_HOLD_TICKS - 10);
    shell(gun, 1);
    step(20);
    expect(gun.isUnderConstruction()).toBe(true);
    step(GUN_HOLD_TICKS);
    expect(gun.isUnderConstruction()).toBe(false);
    // Again at once, with no shelter: that is what guns are for.
    shell(gun, 1);
    expect(gun.isUnderConstruction()).toBe(true);
  });

  test("are forgotten once the ship has gone", () => {
    const gun = build(UnitType.CoastalBattery);
    shell(gun, shellsNeeded(UnitType.CoastalBattery, 1) - 1);
    step(SHORE_SHELL_MEMORY_TICKS + 1);
    shell(gun, 1);
    expect(gun.isUnderConstruction()).toBe(false);
  });

  test("stop any other building for a while, then leave it alone", () => {
    const port = build(UnitType.Port);
    for (let i = 1; i < 5; i++) build(UnitType.City, i);
    const level = port.level();
    shell(port, shellsNeeded(UnitType.Port, 1));
    expect(port.isUnderConstruction()).toBe(true);
    step(STRIKE_KNOCKOUT_TICKS + 1);
    expect(port.isUnderConstruction()).toBe(false);
    shell(port, 20);
    expect(port.isUnderConstruction()).toBe(false);
    step(STRIKE_SHELTER_TICKS);
    shell(port, 6);
    expect(port.isUnderConstruction()).toBe(true);
    expect(port.level()).toBe(level);
  });

  test("never hold more than a quarter of a country", () => {
    const farms = [0, 1, 2, 3, 4, 5, 6, 7].map((i) =>
      build(UnitType.Factory, i),
    );
    for (const farm of farms) shell(farm, 6);
    expect(farms.filter((f) => f.isUnderConstruction())).toHaveLength(2);
  });
});

describe("a warship off a coast", () => {
  test("shells the guns first, then what matters the most", () => {
    const mine = ship();
    const factory = build(UnitType.Factory);
    expect(shoreTarget(game, mine)).toBe(factory);
    const port = build(UnitType.Port, 1);
    expect(shoreTarget(game, mine)).toBe(port);
    const sam = build(UnitType.SAMLauncher, 2);
    expect(shoreTarget(game, mine)).toBe(sam);
    // Not a post far from any fighting, nor a city, ever.
    build(UnitType.DefensePost, 3);
    build(UnitType.City, 4);
    expect(shoreTarget(game, mine)).toBe(sam);
    // One that is silent is left alone for a while.
    shell(sam, 6);
    expect(shoreTarget(game, mine)).toBe(port);
    step(GUN_HOLD_TICKS / 2);
    expect(shoreTarget(game, mine)).toBe(sam);
  });

  test("does not take on a battery alone, unless it was sent there", () => {
    const mine = ship();
    const gun = build(UnitType.CoastalBattery);
    build(UnitType.Port, 1);
    expect(shoreTarget(game, mine)).toBeNull();
    expect(shoreTarget(game, mine, true)).toBe(gun);
    ship();
    expect(shoreTarget(game, mine)).toBe(gun);
  });

  test("leaves countries at peace with it alone", () => {
    const third = game.addPlayer(info("third"));
    const mine = third.buildUnit(UnitType.Warship, sea, { patrolTile: sea });
    build(UnitType.Port);
    expect(shoreTarget(game, mine)).toBeNull();
  });

  test("puts a port out of service by itself, and the guns answer", () => {
    const port = build(UnitType.Port);
    const mine = ship();
    game.addExecution(new WarshipExecution(mine));
    step(170);
    expect(port.isUnderConstruction()).toBe(true);
    expect(mine.health()).toBe(mine.maxHealth());

    const gun = build(UnitType.CoastalBattery, 1);
    game.addExecution(new CoastalBatteryExecution(gun));
    step(20);
    mine.noteFiredAshore();
    step(40);
    expect(mine.health()).toBeLessThan(mine.maxHealth());
  });
});
