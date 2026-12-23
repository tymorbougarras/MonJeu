/**
 * Ships off a coast weigh in the fighting on it.
 */

import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  PlayerInfo,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import {
  SEA_FIRE_RANGE,
  seaFirePercent,
} from "@sovnation/engine-lib/game/SeaRules";
import type { Game, Player, Unit } from "@sovnation/engine/game/Game";
import { groundForecast } from "@sovnation/engine/game/GroundForecast";
import { seaFire, seaFireAt } from "@sovnation/engine/game/SeaFire";
import { beforeEach, describe, expect, test } from "vitest";
import { setup } from "./util/Setup";
import { UseRealAttackLogic } from "./util/TestConfig";
import { declareWar } from "./util/utils";

let game: Game;
let me: Player;
let foe: Player;
let coast: TileRef;

const info = (name: string, type = PlayerType.Human) =>
  new PlayerInfo(name, type, null, name);

/** A ship within reach of that coast. */
function ship(owner: Player, i: number, type = UnitType.Warship): Unit {
  const water: TileRef[] = [];
  game.forEachTile((t) => {
    if (game.isWater(t) && game.euclideanDistSquared(t, coast) <= 100)
      water.push(t);
  });
  return owner.buildUnit(type, water[i * 3], { patrolTile: water[i * 3] });
}

const percent = () => {
  const ships = seaFire(game, me, foe, true);
  return ships === null ? 100 : seaFireAt(game, ships, coast);
};

beforeEach(async () => {
  game = await setup(
    "half_land_half_ocean",
    { infiniteGold: true, instantBuild: true, infiniteTroops: true },
    [],
    undefined,
    // The real rules: TestConfig fights with flat numbers.
    UseRealAttackLogic,
  );
  me = game.addPlayer(info("me"));
  foe = game.addPlayer(info("foe"));
  const land: TileRef[] = [];
  game.forEachTile((t) => {
    if (game.isLand(t)) land.push(t);
  });
  coast = land.find((t) => game.isShore(t))!;
  land.forEach((t) => (game.x(t) < 3 ? me : foe).conquer(t));
  if (game.owner(coast) !== foe) foe.conquer(coast);
  declareWar(game, me, foe);
});

describe("ships off a coast", () => {
  test("count from three fewer to three more, and no further", () => {
    expect([0, 1, 2, 3, 9].map((n) => seaFirePercent(n, 0))).toEqual([
      100, 80, 65, 50, 50,
    ]);
    expect([1, 2, 3, 9].map((n) => seaFirePercent(0, n))).toEqual([
      120, 135, 150, 150,
    ]);
    expect(seaFirePercent(9, 3)).toBe(100);
    expect(seaFirePercent(3, 2)).toBe(80);
  });

  test("make the land by them cheaper to take, or dearer", () => {
    expect(percent()).toBe(100);
    ship(me, 0);
    ship(me, 1);
    expect(percent()).toBe(65);
    ship(foe, 2);
    expect(percent()).toBe(80);
    // A carrier is worth two.
    ship(foe, 3, UnitType.AircraftCarrier);
    expect(percent()).toBe(120);
  });

  test("count while they are fit, and close enough", () => {
    const [far, hurt, home, sub] = [0, 1, 2, 3].map((i) =>
      ship(me, i, i === 3 ? UnitType.Submarine : UnitType.Warship),
    );
    expect(sub.isActive()).toBe(true);
    expect(percent()).toBe(50);
    hurt.modifyHealth(-hurt.maxHealth() * 0.75);
    expect(percent()).toBe(65);
    home.updateWarshipState({ state: "retreating" });
    expect(percent()).toBe(80);
    const ships = seaFire(game, me, foe, true)!;
    const [x, y] = [game.x(far.tile()), game.y(far.tile())];
    expect(
      seaFireAt(game, { ...ships, attacker: [x - 100, y, 1] }, coast),
    ).toBe(100);
    expect(SEA_FIRE_RANGE).toBe(40);
  });

  test("do nothing in peace, nor for tribes", () => {
    ship(me, 0);
    const third = game.addPlayer(info("third"));
    const tribe = game.addPlayer(info("tribe", PlayerType.Bot));
    expect(seaFire(game, me, third, true)).toBeNull();
    expect(seaFire(game, me, tribe, true)).toBeNull();
    expect(seaFire(game, me, null, true)).toBeNull();
  });

  test("are told by the forecast, to the very number", () => {
    const bare = groundForecast(game, me, coast, 50_000)!;
    [0, 1, 2].forEach((i) => ship(me, i));
    const helped = groundForecast(game, me, coast, 50_000)!;
    expect(helped.loss / bare.loss).toBeCloseTo(0.5, 5);
    expect(helped.pace / bare.pace).toBeCloseTo(2, 5);
    expect(helped.kill).toBeCloseTo(bare.kill, 5);
    expect(helped.hardships).toContainEqual({
      what: "ships",
      loss: 0.5,
      slow: 0.5,
    });
    expect(groundForecast(game, foe, coast, 50_000)!.hardships).toEqual([]);
  });
});
