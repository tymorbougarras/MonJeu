import {
  Difficulty,
  PlayerInfo,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { GameMapType } from "@sovnation/engine-api/game/Maps.gen";
import { RESOURCE_TYPES } from "@sovnation/engine-lib/game/Resources";
import { PseudoRandom } from "@sovnation/engine-lib/PseudoRandom";
import { ArmyFieldExecution } from "@sovnation/engine/execution/ArmyFieldExecution";
import { AttackExecution } from "@sovnation/engine/execution/AttackExecution";
import { NationModernBehavior } from "@sovnation/engine/execution/nation/NationModernBehavior";
import { armyField, OrderKind } from "@sovnation/engine/game/ArmyField";
import { Game, Player } from "@sovnation/engine/game/Game";
import { setup } from "./util/Setup";
import { executeTicks } from "./util/utils";

/** Nations use armies, carriers and submarines by difficulty. */
let game: Game;
let nation: Player;
let enemy: Player;

async function start(difficulty: Difficulty, map: string) {
  game = await setup(
    map,
    { infiniteGold: true, instantBuild: true, difficulty },
    [
      new PlayerInfo("nation", PlayerType.Nation, null, "nation_id"),
      new PlayerInfo("enemy", PlayerType.Human, null, "enemy_id"),
    ],
  );
  nation = game.player("nation_id");
  enemy = game.player("enemy_id");
  game.addExecution(new ArmyFieldExecution());
}

function orders(p: Player) {
  return armyField(game)?.field(p).orders ?? [];
}

function own(p: Player, x0: number, x1: number, y0: number, y1: number) {
  for (let x = x0; x < x1; x++) {
    for (let y = y0; y < y1; y++) {
      if (game.isLand(game.ref(x, y))) p.conquer(game.ref(x, y));
    }
  }
}

describe("NationModernBehavior", () => {
  test("Medium brings its mass to an incoming attack", async () => {
    await start(Difficulty.Medium, "big_plains");
    own(nation, 0, 100, 0, 200);
    own(enemy, 100, 200, 0, 200);
    nation.addTroops(500_000);
    enemy.addTroops(500_000);
    // Past the first field step, so the mass stands somewhere.
    executeTicks(game, 12);
    game.addExecution(
      new AttackExecution(100_000, enemy, nation.id(), null, true),
    );
    // The attack opens once the enemy's mass reaches the border.
    for (let i = 0; i < 400 && nation.incomingAttacks().length === 0; i++) {
      executeTicks(game, 1);
    }
    expect(nation.incomingAttacks().length).toBeGreaterThan(0);
    new NationModernBehavior(new PseudoRandom(1), game, nation).act();
    executeTicks(game, 2);
    expect(orders(nation).length).toBeGreaterThan(0);
    expect(nation.units(UnitType.Army)).toHaveLength(0);
  });

  test("Easy only spreads its army on its borders (H), never marches it", async () => {
    await start(Difficulty.Easy, "big_plains");
    own(nation, 0, 100, 0, 200);
    own(enemy, 100, 200, 0, 200);
    nation.addTroops(500_000);
    game.addExecution(
      new AttackExecution(100_000, enemy, nation.id(), null, true),
    );
    executeTicks(game, 12);
    // Its army stands far from the border (else H settles it at once).
    const field = armyField(game)!;
    const f = field.field(nation);
    let all = 0;
    for (const v of f.rest.values()) all += v;
    f.rest.clear();
    f.rest.set(field.cellOf(game.ref(10, 100)), all);
    const behavior = new NationModernBehavior(
      new PseudoRandom(1),
      game,
      nation,
    );
    let spread = 0;
    for (let i = 0; i < 60; i++) {
      behavior.act();
      executeTicks(game, 1);
      const o = orders(nation);
      expect(o.filter((x) => x.kind === OrderKind.Move)).toHaveLength(0);
      if (o.some((x) => x.kind === OrderKind.Spread)) spread++;
    }
    expect(spread).toBeGreaterThan(0);
  });

  test("Medium masses its army on the weakest stretch of a weak neighbour", async () => {
    await start(Difficulty.Medium, "big_plains");
    own(nation, 0, 100, 0, 200);
    own(enemy, 100, 200, 0, 200);
    nation.addTroops(500_000);
    enemy.addTroops(50_000);
    executeTicks(game, 30);
    // The enemy holds the north of the shared border, the south is bare.
    const ef = armyField(game)!.field(enemy);
    const total = [...ef.rest.values()].reduce((a, b) => a + b, 0);
    ef.rest.clear();
    ef.rest.set(armyField(game)!.cellOf(game.ref(104, 20)), total);
    ef.posture = [armyField(game)!.cellOf(game.ref(104, 20))];
    ef.postureSpread = false;
    const behavior = new NationModernBehavior(
      new PseudoRandom(5),
      game,
      nation,
    );
    let move = null;
    for (let i = 0; i < 80 && move === null; i++) {
      behavior.act();
      executeTicks(game, 1);
      move = orders(nation).find((x) => x.kind === OrderKind.Move) ?? null;
    }
    expect(move).not.toBeNull();
    // Toward the shared border, away from the enemy's mass in the north.
    expect(game.x(move!.target)).toBeGreaterThanOrEqual(95);
    expect(game.y(move!.target)).toBeGreaterThan(60);
  });

  test("Impossible builds carriers and submarines at its ports", async () => {
    await start(Difficulty.Impossible, "half_land_half_ocean");
    own(nation, 0, 8, 0, 16);
    nation.buildUnit(UnitType.Port, game.ref(7, 8), {});
    nation.addGold(100_000_000n);
    const behavior = new NationModernBehavior(
      new PseudoRandom(7),
      game,
      nation,
    );
    for (let i = 0; i < 300; i++) {
      behavior.act();
      executeTicks(game, 1);
    }
    expect(nation.units(UnitType.AircraftCarrier)).toHaveLength(2);
    expect(nation.units(UnitType.Submarine)).toHaveLength(2);
  });

  test("Medium guards a threatened port with a coastal battery", async () => {
    await start(Difficulty.Medium, "half_land_half_ocean");
    // The test map's coast is only 16 tiles long.
    vi.spyOn(game.config(), "structureMinDist").mockReturnValue(4);
    own(nation, 0, 8, 0, 16);
    nation.buildUnit(UnitType.Port, game.ref(7, 8), {});
    nation.addGold(100_000_000n);
    enemy.buildUnit(UnitType.Warship, game.ref(12, 8), {
      patrolTile: game.ref(12, 8),
    });
    const behavior = new NationModernBehavior(
      new PseudoRandom(3),
      game,
      nation,
    );
    // Nations act every few ticks, never on two ticks in a row (a queued
    // structure only stands the tick after).
    for (let i = 0; i < 40; i++) {
      behavior.act();
      executeTicks(game, 2);
    }
    expect(nation.units(UnitType.CoastalBattery)).toHaveLength(1);
  });

  test("Hard claims resource sites in regions it holds", async () => {
    game = await setup(
      "big_plains",
      {
        gameMap: GameMapType.World4000,
        instantBuild: true,
        difficulty: Difficulty.Hard,
      },
      [new PlayerInfo("nation", PlayerType.Nation, null, "nation_id")],
    );
    nation = game.player("nation_id");
    own(nation, 0, 200, 0, 200);
    nation.addGold(1_000_000_000n);
    const behavior = new NationModernBehavior(
      new PseudoRandom(5),
      game,
      nation,
    );
    for (let i = 0; i < 200; i++) {
      behavior.act();
      executeTicks(game, 1);
    }
    const sites = RESOURCE_TYPES.flatMap((t) => nation.units(t));
    expect(sites.length).toBeGreaterThan(0);
  });
});
