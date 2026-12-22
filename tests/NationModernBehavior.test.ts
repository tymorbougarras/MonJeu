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
import { BorderGarrisonExecution } from "@sovnation/engine/execution/BorderGarrisonExecution";
import { NationModernBehavior } from "@sovnation/engine/execution/nation/NationModernBehavior";
import { wantedResourceSite } from "@sovnation/engine/execution/nation/NationResources";
import { NationStructureBehavior } from "@sovnation/engine/execution/nation/NationStructureBehavior";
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

  test("Easy spreads its army on its borders (H), and sometimes brings a little of it where it is attacked", async () => {
    await start(Difficulty.Easy, "big_plains");
    own(nation, 0, 100, 0, 200);
    own(enemy, 100, 200, 0, 200);
    nation.addTroops(500_000);
    enemy.addTroops(500_000);
    executeTicks(game, 12);
    game.addExecution(
      new AttackExecution(100_000, enemy, nation.id(), null, true),
    );
    // The attack opens once the enemy's mass reaches the border.
    for (let i = 0; i < 400 && nation.incomingAttacks().length === 0; i++) {
      executeTicks(game, 1);
    }
    expect(nation.incomingAttacks().length).toBeGreaterThan(0);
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
    let marched = 0;
    for (let i = 0; i < 60; i++) {
      behavior.act();
      executeTicks(game, 1);
      const o = orders(nation);
      // One march at a time, with a tenth of the army.
      const moves = o.filter((x) => x.kind === OrderKind.Move);
      expect(moves.length).toBeLessThanOrEqual(1);
      for (const move of moves) {
        let carried = 0;
        for (const v of move.carried.values()) carried += v;
        expect(carried).toBeLessThanOrEqual(nation.troops() * 0.12);
        marched++;
      }
      if (o.some((x) => x.kind === OrderKind.Spread)) spread++;
    }
    expect(spread).toBeGreaterThan(0);
    expect(marched).toBeGreaterThan(0);
  });

  /** Half its army stands inside its land: the guard walks it to the border. */
  async function onItsWayToTheBorder(difficulty: Difficulty, attack = 0) {
    await start(difficulty, "big_plains");
    own(nation, 0, 100, 0, 200);
    own(enemy, 100, 200, 0, 200);
    nation.addTroops(500_000);
    enemy.addTroops(500_000);
    executeTicks(game, 12);
    if (attack > 0) {
      game.addExecution(
        new AttackExecution(attack, nation, enemy.id(), null, true),
      );
      for (let i = 0; i < 400 && nation.outgoingAttacks().length === 0; i++) {
        executeTicks(game, 1);
      }
      expect(nation.outgoingAttacks().length).toBeGreaterThan(0);
    }
    const field = armyField(game)!;
    const f = field.field(nation);
    let half = 0;
    for (const [cell, troops] of [...f.rest]) {
      f.rest.set(cell, troops / 2);
      half += troops / 2;
    }
    f.rest.set(field.cellOf(game.ref(10, 100)), half);
    const walks = (kind: OrderKind) =>
      orders(nation).some((x) => x.kind === kind);
    for (let i = 0; i < 60 && !walks(OrderKind.Line); i++) {
      executeTicks(game, 1);
    }
    expect(walks(OrderKind.Line)).toBe(true);
    return walks;
  }

  test("Medium brings its mass to the front it attacks, whatever walks to its borders", async () => {
    const walks = await onItsWayToTheBorder(Difficulty.Medium, 100_000);
    expect(nation.outgoingAttacks().length).toBeGreaterThan(0);
    new NationModernBehavior(new PseudoRandom(1), game, nation).act();
    executeTicks(game, 2);
    expect(walks(OrderKind.Move)).toBe(true);
  });

  test("Easy spreads its army while a part of it walks to its borders, not while a column gathers", async () => {
    const walks = await onItsWayToTheBorder(Difficulty.Easy);
    const behavior = new NationModernBehavior(
      new PseudoRandom(1),
      game,
      nation,
    );
    const spreads = (acts: number) => {
      const add = vi.spyOn(game, "addExecution");
      for (let i = 0; i < acts; i++) behavior.act();
      const n = add.mock.calls.filter(
        ([e]) => e instanceof BorderGarrisonExecution,
      ).length;
      add.mockRestore();
      return n;
    };
    expect(spreads(60)).toBeGreaterThan(0);
    const front = game.ref(99, 100);
    armyField(game)!.reinforce(nation, front, enemy.smallID(), 50_000, true);
    expect(walks(OrderKind.Reinforce)).toBe(true);
    expect(spreads(60)).toBe(0);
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

  test.each([
    [Difficulty.Easy, 1],
    [Difficulty.Medium, 2],
    [Difficulty.Hard, 3],
    [Difficulty.Impossible, 4],
  ])(
    "%s guards a threatened port with a coastal battery, up to level %i",
    async (difficulty, level) => {
      await start(difficulty, "half_land_half_ocean");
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
      for (let i = 0; i < 80; i++) {
        behavior.act();
        executeTicks(game, 2);
      }
      const batteries = nation.units(UnitType.CoastalBattery);
      expect(batteries).toHaveLength(1);
      expect(batteries[0].level()).toBe(level);
    },
  );

  test.each([
    [Difficulty.Easy, 1],
    [Difficulty.Medium, 2],
    [Difficulty.Hard, 3],
    [Difficulty.Impossible, 4],
  ])(
    "%s opens %i resource sites on the land it holds",
    async (difficulty, expected) => {
      game = await setup(
        "big_plains",
        { gameMap: GameMapType.World4000, instantBuild: true, difficulty },
        [new PlayerInfo("nation", PlayerType.Nation, null, "nation_id")],
      );
      nation = game.player("nation_id");
      // Wild land all around: its borders tell where its land lies.
      own(nation, 1, 199, 1, 199);
      nation.addGold(1_000_000_000n);
      const behavior = new NationModernBehavior(
        new PseudoRandom(5),
        game,
        nation,
      );
      const sites = () =>
        RESOURCE_TYPES.reduce((n, t) => n + nation.units(t).length, 0);
      const act = (times: number) => {
        for (let i = 0; i < times; i++) {
          behavior.act();
          executeTicks(game, 2);
        }
      };
      // Its first cities come first.
      act(20);
      expect(sites()).toBe(0);
      for (let i = 0; i < 5; i++) {
        nation.buildUnit(UnitType.City, game.ref(100, 10 + 40 * i), {});
      }
      act(100);
      expect(sites()).toBe(expected);
    },
  );

  test("holds its gold for a resource site it can soon afford", async () => {
    game = await setup(
      "big_plains",
      { gameMap: GameMapType.World4000, difficulty: Difficulty.Hard },
      [new PlayerInfo("nation", PlayerType.Nation, null, "nation_id")],
    );
    nation = game.player("nation_id");
    own(nation, 1, 199, 1, 199);
    for (let i = 0; i < 4; i++) {
      nation.buildUnit(UnitType.City, game.ref(100, 10 + 40 * i), {});
    }
    // Landlocked, its first factory comes before all else.
    nation.buildUnit(UnitType.Factory, game.ref(100, 185), {});
    const structures = new NationStructureBehavior(
      new PseudoRandom(7),
      game,
      nation,
    );
    // Rich enough for another building, and for a site within two minutes of income.
    nation.addGold(400_000n);
    expect(wantedResourceSite(game, nation)).not.toBeNull();
    const add = vi.spyOn(game, "addExecution");
    expect(structures["doHandleStructures"]()).toBe(false);
    expect(add).not.toHaveBeenCalled();
    // Two minutes of its income no longer pay for one: it builds instead.
    nation.removeGold(nation.gold());
    vi.spyOn(nation, "goldEarned").mockReturnValue(1000n);
    nation.addGold(400_000n);
    expect(wantedResourceSite(game, nation)).toBeNull();
    expect(structures["doHandleStructures"]()).toBe(true);
  });
});
