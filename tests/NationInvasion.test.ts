import { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  Difficulty,
  PlayerInfo,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { BOAT_WAIT } from "@sovnation/engine-lib/game/Balance";
import { coastalBatteryRange } from "@sovnation/engine-lib/game/CoastalBattery";
import { PseudoRandom } from "@sovnation/engine-lib/PseudoRandom";
import { ArmyFieldExecution } from "@sovnation/engine/execution/ArmyFieldExecution";
import { AttackExecution } from "@sovnation/engine/execution/AttackExecution";
import { NationAttackBehavior } from "@sovnation/engine/execution/nation/NationAttackBehavior";
import { NationEmojiBehavior } from "@sovnation/engine/execution/nation/NationEmojiBehavior";
import { NationStance } from "@sovnation/engine/execution/nation/NationStance";
import { NationWarshipBehavior } from "@sovnation/engine/execution/nation/NationWarshipBehavior";
import { TransportShipExecution } from "@sovnation/engine/execution/TransportShipExecution";
import { armyField } from "@sovnation/engine/game/ArmyField";
import { createGame, L, W } from "./core/pathfinding/_fixtures";

/**
 * With the living army on: home at x < 64, a sea, and the enemy's land from
 * x = 96. `nation` already holds a beach there, 8 tiles square, that a few
 * troops guard; its army is home.
 */
describe("A second wave over the sea", () => {
  const HOME = 64;
  const COAST = 96;

  function setupBeach(
    difficulty: Difficulty,
    type: PlayerType = PlayerType.Nation,
  ) {
    const width = 160;
    const height = 160;
    const grid: string[] = [];
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        grid.push(x < HOME || x >= COAST ? L : W);
      }
    }
    const game = createGame({ width, height, grid }, { difficulty });
    game.endSpawnPhase();
    game.addPlayer(new PlayerInfo("nation", type, null, "nation_id"));
    game.addPlayer(
      new PlayerInfo("enemy", PlayerType.Nation, null, "enemy_id"),
    );
    const nation = game.player("nation_id");
    const enemy = game.player("enemy_id");
    const onBeach = (t: TileRef) =>
      game.x(t) >= COAST && game.x(t) < COAST + 8 && game.y(t) < 8;
    game.map().forEachTile((t) => {
      if (!game.map().isLand(t)) return;
      (game.x(t) < HOME || onBeach(t) ? nation : enemy).conquer(t);
    });
    nation.setTroops(200_000);
    enemy.setTroops(20_000);
    game.addExecution(new ArmyFieldExecution());
    // The army takes its place on the map
    for (let i = 0; i < 20; i++) game.executeNextTick();
    const field = armyField(game)!;
    // Everybody home, a hundred men on the beach
    const beach = game.ref(COAST + 4, 4);
    const all = field.take(nation, beach, Infinity, Infinity);
    field.deposit(nation, beach, 100);
    field.deposit(nation, game.ref(20, 32), all - 100);

    const random = new PseudoRandom(42);
    const emoji = new NationEmojiBehavior(random, game, nation);
    const behavior = new NationAttackBehavior(
      random,
      game,
      nation,
      0,
      0,
      0,
      new NationStance(random, game, nation),
      emoji,
      new NationWarshipBehavior(random, game, nation, emoji),
    );
    const spy = vi.spyOn(game, "addExecution");
    const orders = () => spy.mock.calls.map((c) => c[0]);
    return { game, nation, enemy, field, beach, behavior, orders };
  }

  it.each([
    Difficulty.Easy,
    Difficulty.Medium,
    Difficulty.Hard,
    Difficulty.Impossible,
  ])("%s sails again, from home, though it holds a beach", (difficulty) => {
    const { game, nation, enemy, behavior, orders } = setupBeach(difficulty);
    expect(behavior.sendAttack(enemy, true)).toBe(true);
    expect(orders().some((e) => e instanceof AttackExecution)).toBe(false);
    expect(orders().some((e) => e instanceof TransportShipExecution)).toBe(
      true,
    );
    // Its soldiers walk to the coast first, like a person's.
    game.executeNextTick();
    expect(nation.units(UnitType.TransportShip)).toHaveLength(0);
    expect(nation.boatsWaiting()).toHaveLength(1);
    let boat = nation.units(UnitType.TransportShip)[0];
    for (let i = 0; i < BOAT_WAIT + 10 && boat === undefined; i++) {
      game.executeNextTick();
      boat = nation.units(UnitType.TransportShip)[0];
    }
    expect(boat).toBeDefined();
    expect(game.x(boat.tile())).toBeLessThan(HOME + 8);
    expect(boat.troops()).toBeGreaterThan(30_000);
  });

  it("a person's boat leaves from home too, where the army is", () => {
    const { game, nation } = setupBeach(Difficulty.Medium, PlayerType.Human);
    game.addExecution(
      new TransportShipExecution(nation, game.ref(COAST, 16), 50_000),
    );
    let boat = nation.units(UnitType.TransportShip)[0];
    for (let i = 0; i < 400 && boat === undefined; i++) {
      game.executeNextTick();
      boat = nation.units(UnitType.TransportShip)[0];
    }
    expect(boat).toBeDefined();
    expect(game.x(boat.tile())).toBeLessThan(HOME + 8);
    expect(boat.troops()).toBeGreaterThan(40_000);
  });

  it("an attack takes only the soldiers who can walk to its front", () => {
    const { game, nation, enemy, beach } = setupBeach(Difficulty.Hard);
    const before = nation.troops();
    game.addExecution(
      new AttackExecution(50_000, nation, enemy.id(), null, true, beach),
    );
    game.executeNextTick();
    expect(before - nation.troops()).toBeLessThanOrEqual(100);
  });

  it.each([Difficulty.Hard, Difficulty.Impossible])(
    "%s: an attack on its beach doesn't hold up the wars of the army at home",
    (difficulty) => {
      const { enemy, nation, behavior } = setupBeach(difficulty);
      enemy.createAttack(nation, 5_000, null, new Set());
      expect(nation.incomingAttacks()).toHaveLength(1);
      expect(behavior["retaliate"]()).toBe(false);
    },
  );

  it.each([Difficulty.Medium, Difficulty.Hard, Difficulty.Impossible])(
    "%s lands beside the wall of a coastal battery, not on it",
    (difficulty) => {
      const { game, enemy, behavior } = setupBeach(difficulty);
      const route = () => behavior["planBoatRoute"](enemy)!;
      const direct = route().landing;
      const battery = enemy.buildUnit(
        UnitType.CoastalBattery,
        game.ref(COAST + 4, game.y(direct)),
        {},
      );
      const walled = () =>
        game.euclideanDistSquared(battery.tile(), route().landing) <=
        coastalBatteryRange(battery.level()) ** 2;
      expect(walled()).toBe(false);
    },
  );

  it("an attack counts only the troops that can walk to it", () => {
    const { game, nation, enemy, behavior, orders } = setupBeach(
      Difficulty.Medium,
    );
    // Now most of the army stands on the beach: it attacks from there
    const field = armyField(game)!;
    const beach = game.ref(COAST + 4, 4);
    const all = field.take(nation, beach, Infinity, Infinity);
    field.deposit(nation, beach, 120_000);
    field.deposit(nation, game.ref(20, 32), all - 120_000);
    expect(behavior.sendAttack(enemy, true)).toBe(true);
    const [attack] = orders().filter((e) => e instanceof AttackExecution);
    expect(attack).toBeDefined();
    expect(attack["startTroops"]).toBeLessThanOrEqual(120_000);
    expect(attack["startTroops"]).toBeGreaterThan(100_000);
  });
});
