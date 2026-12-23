import { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  PlayerInfo,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { AircraftCarrierExecution } from "@sovnation/engine/execution/air/AircraftCarrierExecution";
import { ShellExecution } from "@sovnation/engine/execution/ShellExecution";
import { SubmarineExecution } from "@sovnation/engine/execution/SubmarineExecution";
import { WarshipExecution } from "@sovnation/engine/execution/WarshipExecution";
import { Game, Player, Unit } from "@sovnation/engine/game/Game";
import { beforeEach, describe, expect, test } from "vitest";
import { setup } from "./util/Setup";
import { declareWar, executeTicks } from "./util/utils";

/**
 * SovNation: ships fight the ships of a country at war with theirs, or those
 * that are after their own. The others pass each other by.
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

function warship(p: Player, tile: TileRef): Unit {
  const u = p.buildUnit(UnitType.Warship, tile, { patrolTile: tile });
  game.addExecution(new WarshipExecution(u));
  return u;
}

const isWhole = (u: Unit) => u.isActive() && u.health() === u.maxHealth();

describe("without a war", () => {
  test("two fleets side by side don't fire a shot", () => {
    const ships = [0, 20, 40].flatMap((y) => [
      warship(me, at(-10, y)),
      warship(them, at(10, y)),
    ]);
    executeTicks(game, 200);
    expect(ships.every(isWhole)).toBe(true);
    expect(ships.every((s) => s.targetUnit() === undefined)).toBe(true);
    expect(game.wars().atWar(me, them)).toBe(false);
    declareWar(game, me, them);
    executeTicks(game, 60);
    expect(ships.every(isWhole)).toBe(false);
  });

  test("a carrier and a submarine leave a passing warship alone", () => {
    const post = at(0);
    const c = me.buildUnit(UnitType.AircraftCarrier, post, {
      patrolTile: post,
    });
    game.addExecution(new AircraftCarrierExecution(c));
    const s = me.buildUnit(UnitType.Submarine, at(0, 40), {
      patrolTile: at(0, 40),
    });
    s.setTargetable(false);
    game.addExecution(new SubmarineExecution(s));
    const passing = warship(them, at(25, 25));
    executeTicks(game, 300);
    expect(isWhole(passing)).toBe(true);
    expect(isWhole(c)).toBe(true);
    expect(isWhole(s)).toBe(true);
    // Nor does it give the submarine away.
    expect(s.isTargetable()).toBe(false);
  });

  test("whoever is after one of ours is fired at, and it fires back", () => {
    const guard = warship(me, at(0));
    const raider = warship(them, at(40));
    executeTicks(game, 20);
    expect(isWhole(raider)).toBe(true);
    const port = me.buildUnit(UnitType.Port, [...me.tiles()][0], {});
    const merchant = me.buildUnit(UnitType.TradeShip, at(60), {
      targetUnit: port,
    });
    raider.setTargetUnit(merchant);
    executeTicks(game, 2);
    expect(guard.targetUnit()).toBe(raider);
    executeTicks(game, 60);
    expect(isWhole(raider)).toBe(false);
    expect(isWhole(guard)).toBe(false);
  });
});

test("the last shells of a sunk ship don't sink the one that beat it", () => {
  declareWar(game, me, them);
  const loser = them.buildUnit(UnitType.Warship, at(30), {
    patrolTile: at(30),
  });
  const winner = me.buildUnit(UnitType.Warship, at(0), { patrolTile: at(0) });
  game.addExecution(new ShellExecution(at(30), them, loser, winner));
  executeTicks(game, 3);
  expect(game.units(UnitType.Shell)).toHaveLength(1);
  loser.delete(false);
  executeTicks(game, 30);
  expect(game.units(UnitType.Shell)).toHaveLength(0);
  expect(isWhole(winner)).toBe(true);
});

test("three ships some way apart hold against three", () => {
  declareWar(game, me, them);
  const executions = [-60, 0, 60].map((y) => {
    const u = me.buildUnit(UnitType.Warship, at(-20, y), {
      patrolTile: at(-20, y),
    });
    const ex = new WarshipExecution(u);
    game.addExecution(ex);
    return ex;
  });
  for (const y of [-10, 0, 10]) warship(them, at(60, y));
  for (let i = 0; i < 60; i++) {
    executeTicks(game, 1);
    for (const ex of executions) expect(ex.tactic()).not.toBe("regroup");
  }
});
